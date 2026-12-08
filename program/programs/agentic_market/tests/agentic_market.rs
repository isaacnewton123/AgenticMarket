use agentic_market::{
    constants::{
        BALANCED_PROB_BPS, CONFIG_SEED, FULL_EXIT_SENTINEL, MARKET_SEED, MIN_DISPUTE_WINDOW,
        MIN_SOURCE_TIMEOUT, OUTCOME_DOWN, OUTCOME_UP, PERIOD_1H, POSITION_SEED,
        PYTH_BTC_USD_FEED_ID, PYTH_PRICE_UPDATE_V2_DISCRIMINATOR, PYTH_RECEIVER_PROGRAM_ID,
        UNIT, USDC_DECIMALS, VAULT_SEED,
    },
    events::{ConfigInitialized, MarketCreated, TradeExecuted, VaultFunded},
    state::{
        compute_market_id, Config, CreateMarketParams, InitializeParams, Market, MarketKind,
        Position,
    },
};
use anchor_lang::{
    prelude::Pubkey,
    solana_program::{
        instruction::Instruction, program_option::COption, program_pack::Pack, system_program,
    },
    AccountDeserialize, Discriminator, Event, InstructionData, ToAccountMetas,
};
use litesvm::{
    types::{FailedTransactionMetadata, TransactionMetadata},
    LiteSVM,
};
use solana_account::Account;
use solana_clock::Clock;
use solana_keypair::Keypair;
use solana_message::{Message, VersionedMessage};
use solana_signer::Signer;
use solana_transaction::versioned::VersionedTransaction;
use spl_token_interface::state::{Account as SplTokenAccount, AccountState, Mint as SplMint};

const ONE_USDC: u64 = UNIT;
const BASE_TS: i64 = 1_760_000_400; // Cleanly divisible by 3600 (1h)

fn token_program_id() -> Pubkey {
    anchor_spl::token::ID
}

fn config_pda() -> (Pubkey, u8) {
    Pubkey::find_program_address(&[CONFIG_SEED], &agentic_market::id())
}

fn vault_pda() -> (Pubkey, u8) {
    Pubkey::find_program_address(&[VAULT_SEED], &agentic_market::id())
}

fn market_pda(market_id: &[u8; 32]) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[MARKET_SEED, market_id.as_ref()], &agentic_market::id())
}

fn position_pda(market: &Pubkey, trader: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(
        &[POSITION_SEED, market.as_ref(), trader.as_ref()],
        &agentic_market::id(),
    )
}

fn set_clock(svm: &mut LiteSVM, unix_timestamp: i64) {
    let mut clock = svm.get_sysvar::<Clock>();
    clock.unix_timestamp = unix_timestamp;
    svm.set_sysvar::<Clock>(&clock);
}

fn create_spl_mint(svm: &mut LiteSVM, mint_pubkey: Pubkey, decimals: u8) {
    let mint = SplMint {
        mint_authority: COption::Some(Pubkey::new_unique()),
        supply: 1_000_000_000_000,
        decimals,
        is_initialized: true,
        freeze_authority: COption::None,
    };
    let mut data: Vec<u8> = Vec::from([0u8; SplMint::LEN]);
    SplMint::pack(mint, data.as_mut_slice()).unwrap();
    let lamports = svm.minimum_balance_for_rent_exemption(data.len());
    svm.set_account(
        mint_pubkey,
        Account {
            lamports,
            data,
            owner: token_program_id(),
            executable: false,
            rent_epoch: 0,
        },
    )
    .unwrap();
}

fn create_spl_token_account(
    svm: &mut LiteSVM,
    token_account_pubkey: Pubkey,
    mint: Pubkey,
    owner: Pubkey,
    amount: u64,
) {
    let acc = SplTokenAccount {
        mint,
        owner,
        amount,
        delegate: COption::None,
        state: AccountState::Initialized,
        is_native: COption::None,
        delegated_amount: 0,
        close_authority: COption::None,
    };
    let mut data: Vec<u8> = Vec::from([0u8; SplTokenAccount::LEN]);
    SplTokenAccount::pack(acc, data.as_mut_slice()).unwrap();
    let lamports = svm.minimum_balance_for_rent_exemption(data.len());
    svm.set_account(
        token_account_pubkey,
        Account {
            lamports,
            data,
            owner: token_program_id(),
            executable: false,
            rent_epoch: 0,
        },
    )
    .unwrap();
}

fn read_token_amount(svm: &LiteSVM, pubkey: &Pubkey) -> u64 {
    let acc = svm.get_account(pubkey).unwrap();
    SplTokenAccount::unpack(&acc.data).unwrap().amount
}

fn write_mock_pyth(
    svm: &mut LiteSVM,
    pubkey: Pubkey,
    owner: Pubkey,
    discriminator: [u8; 8],
    verification_level: u8,
    feed_id: [u8; 32],
    price: i64,
    conf: u64,
    exponent: i32,
    publish_time: i64,
) {
    let mut data: Vec<u8> = Vec::from([0u8; 134]);
    data[0..8].copy_from_slice(&discriminator);
    data[40] = verification_level;
    data[41..73].copy_from_slice(&feed_id);
    data[73..81].copy_from_slice(&price.to_le_bytes());
    data[81..89].copy_from_slice(&conf.to_le_bytes());
    data[89..93].copy_from_slice(&exponent.to_le_bytes());
    data[93..101].copy_from_slice(&publish_time.to_le_bytes());
    data[101..109].copy_from_slice(&publish_time.saturating_sub(1).to_le_bytes());
    data[109..117].copy_from_slice(&price.to_le_bytes());
    data[117..125].copy_from_slice(&conf.to_le_bytes());
    data[125..133].copy_from_slice(&100u64.to_le_bytes());
    let lamports = svm.minimum_balance_for_rent_exemption(data.len());
    svm.set_account(
        pubkey,
        Account {
            lamports,
            data,
            owner,
            executable: false,
            rent_epoch: 0,
        },
    )
    .unwrap();
}

fn send_ix(
    svm: &mut LiteSVM,
    ix: Instruction,
    payer: &Keypair,
    signers: &[&Keypair],
) -> Result<TransactionMetadata, FailedTransactionMetadata> {
    svm.expire_blockhash();
    let blockhash = svm.latest_blockhash();
    let msg = Message::new_with_blockhash(&[ix], Some(&payer.pubkey()), &blockhash);
    let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(msg), signers).unwrap();
    svm.send_transaction(tx)
}

fn decode_b64(input: &str) -> Option<Vec<u8>> {
    fn val(b: u8) -> Option<u8> {
        match b {
            b'A'..=b'Z' => Some(b - b'A'),
            b'a'..=b'z' => Some(b - b'a' + 26),
            b'0'..=b'9' => Some(b - b'0' + 52),
            b'+' => Some(62),
            b'/' => Some(63),
            _ => None,
        }
    }
    let bytes = input.trim().as_bytes();
    if bytes.len() % 4 != 0 {
        return None;
    }
    let mut out = Vec::with_capacity((bytes.len() / 4) * 3);
    for chunk in bytes.chunks_exact(4) {
        let a = val(chunk[0])?;
        let b = val(chunk[1])?;
        out.push((a << 2) | (b >> 4));
        if chunk[2] != b'=' {
            let c = val(chunk[2])?;
            out.push((b << 4) | (c >> 2));
            if chunk[3] != b'=' {
                let d = val(chunk[3])?;
                out.push((c << 6) | d);
            }
        }
    }
    Some(out)
}

fn find_anchor_event<E: Event + anchor_lang::AnchorDeserialize>(
    meta: &TransactionMetadata,
) -> Option<E> {
    let disc = E::DISCRIMINATOR;
    for log in &meta.logs {
        if let Some(b64) = log.strip_prefix("Program data: ") {
            if let Some(decoded) = decode_b64(b64) {
                if decoded.len() >= 8 && &decoded[..8] == disc {
                    let mut slice = &decoded[8..];
                    if let Ok(evt) = E::deserialize(&mut slice) {
                        return Some(evt);
                    }
                }
            }
        }
    }
    None
}

struct TestEnv {
    svm: LiteSVM,
    authority: Keypair,
    usdc_mint: Pubkey,
    pyth_feed: Pubkey,
}

impl TestEnv {
    fn new(max_outflow: u64, max_seed: u64, vault_funding: u64) -> Self {
        let mut svm = LiteSVM::new();
        let bytes = include_bytes!(concat!(
            env!("CARGO_TARGET_TMPDIR"),
            "/../deploy/agentic_market.so"
        ));
        svm.add_program(agentic_market::id(), bytes).unwrap();
        set_clock(&mut svm, BASE_TS);

        let authority = Keypair::new();
        svm.airdrop(&authority.pubkey(), 10_000_000_000).unwrap();

        let usdc_mint = Pubkey::new_unique();
        create_spl_mint(&mut svm, usdc_mint, USDC_DECIMALS);

        let authority_usdc = Pubkey::new_unique();
        create_spl_token_account(
            &mut svm,
            authority_usdc,
            usdc_mint,
            authority.pubkey(),
            vault_funding + 1_000_000 * ONE_USDC,
        );

        let pyth_feed = Pubkey::new_unique();
        write_mock_pyth(
            &mut svm,
            pyth_feed,
            PYTH_RECEIVER_PROGRAM_ID,
            PYTH_PRICE_UPDATE_V2_DISCRIMINATOR,
            1,
            PYTH_BTC_USD_FEED_ID,
            9_500_000_000_000, // $95,000.00 @ expo -8
            50_000_000,
            -8,
            BASE_TS - 5,
        );

        let (config, _) = config_pda();
        let (vault, _) = vault_pda();
        let init_ix = Instruction::new_with_bytes(
            agentic_market::id(),
            &agentic_market::instruction::Initialize {
                params: InitializeParams {
                    pyth_btc_feed_id: PYTH_BTC_USD_FEED_ID,
                    max_outflow_per_window: max_outflow,
                    max_seed_per_market: max_seed,
                    feed_max_staleness: 60,
                    max_conf_bps: 100,
                },
            }
            .data(),
            agentic_market::accounts::Initialize {
                authority: authority.pubkey(),
                config,
                usdc_mint,
                vault_token_account: vault,
                token_program: token_program_id(),
                system_program: system_program::ID,
            }
            .to_account_metas(None),
        );
        let init_meta = send_ix(&mut svm, init_ix, &authority, &[&authority]).unwrap();
        let init_evt: ConfigInitialized =
            find_anchor_event(&init_meta).expect("ConfigInitialized event");
        assert_eq!(init_evt.authority, authority.pubkey());
        assert_eq!(init_evt.usdc_mint, usdc_mint);

        if vault_funding > 0 {
            let fund_ix = Instruction::new_with_bytes(
                agentic_market::id(),
                &agentic_market::instruction::FundVault {
                    amount: vault_funding,
                }
                .data(),
                agentic_market::accounts::FundVault {
                    funder: authority.pubkey(),
                    config,
                    usdc_mint,
                    funder_usdc: authority_usdc,
                    vault_token_account: vault,
                    token_program: token_program_id(),
                }
                .to_account_metas(None),
            );
            let fund_meta = send_ix(&mut svm, fund_ix, &authority, &[&authority]).unwrap();
            let fund_evt: VaultFunded = find_anchor_event(&fund_meta).expect("VaultFunded event");
            assert_eq!(fund_evt.amount, vault_funding);
            assert_eq!(fund_evt.new_vault_balance, vault_funding);
        }

        Self {
            svm,
            authority,
            usdc_mint,
            pyth_feed,
        }
    }

    fn new_trader(&mut self, usdc_amount: u64) -> (Keypair, Pubkey) {
        let kp = Keypair::new();
        self.svm.airdrop(&kp.pubkey(), 2_000_000_000).unwrap();
        let ata = Pubkey::new_unique();
        create_spl_token_account(&mut self.svm, ata, self.usdc_mint, kp.pubkey(), usdc_amount);
        (kp, ata)
    }

    fn create_market(
        &mut self,
        params: CreateMarketParams,
        pyth_opt: Option<Pubkey>,
    ) -> Result<TransactionMetadata, FailedTransactionMetadata> {
        let (config, _) = config_pda();
        let (vault, _) = vault_pda();
        let (market, _) = market_pda(&params.market_id);
        let ix = Instruction::new_with_bytes(
            agentic_market::id(),
            &agentic_market::instruction::CreateMarket { params }.data(),
            agentic_market::accounts::CreateMarket {
                authority: self.authority.pubkey(),
                config,
                vault_token_account: vault,
                market,
                pyth_price_update: pyth_opt,
                system_program: system_program::ID,
            }
            .to_account_metas(None),
        );
        send_ix(&mut self.svm, ix, &self.authority, &[&self.authority])
    }

    fn buy(
        &mut self,
        market: Pubkey,
        trader: &Keypair,
        trader_usdc: Pubkey,
        outcome: u8,
        collateral_in: u64,
        min_shares_out: u64,
    ) -> Result<TransactionMetadata, FailedTransactionMetadata> {
        let (config, _) = config_pda();
        let (vault, _) = vault_pda();
        let (position, _) = position_pda(&market, &trader.pubkey());
        let ix = Instruction::new_with_bytes(
            agentic_market::id(),
            &agentic_market::instruction::Buy {
                outcome,
                collateral_in,
                min_shares_out,
            }
            .data(),
            agentic_market::accounts::Buy {
                trader: trader.pubkey(),
                config,
                market,
                position,
                usdc_mint: self.usdc_mint,
                trader_usdc,
                vault_token_account: vault,
                token_program: token_program_id(),
                system_program: system_program::ID,
            }
            .to_account_metas(None),
        );
        send_ix(&mut self.svm, ix, trader, &[trader])
    }

    fn sell(
        &mut self,
        market: Pubkey,
        trader: &Keypair,
        trader_usdc: Pubkey,
        outcome: u8,
        shares_in: u64,
        min_collateral_out: u64,
    ) -> Result<TransactionMetadata, FailedTransactionMetadata> {
        let (config, _) = config_pda();
        let (vault, _) = vault_pda();
        let (position, _) = position_pda(&market, &trader.pubkey());
        let ix = Instruction::new_with_bytes(
            agentic_market::id(),
            &agentic_market::instruction::Sell {
                outcome,
                shares_in,
                min_collateral_out,
            }
            .data(),
            agentic_market::accounts::Sell {
                trader: trader.pubkey(),
                config,
                market,
                position,
                usdc_mint: self.usdc_mint,
                trader_usdc,
                vault_token_account: vault,
                token_program: token_program_id(),
            }
            .to_account_metas(None),
        );
        send_ix(&mut self.svm, ix, trader, &[trader])
    }
}

fn build_price_1h_params(seed: u64, start_time: i64, rules_tag: u8) -> CreateMarketParams {
    let mut p = CreateMarketParams {
        market_id: [0u8; 32],
        kind: MarketKind::Price1h,
        start_time,
        cutoff_time: start_time + PERIOD_1H - 300,
        end_time: start_time + PERIOD_1H,
        dispute_window: 0,
        source_timeout: 0,
        twap_window: 1_800,
        seed,
        initial_prob_up_bps: BALANCED_PROB_BPS,
        rules_hash: [rules_tag; 32],
    };
    p.market_id = compute_market_id(&p);
    p
}

fn build_trend_params(
    seed: u64,
    prob_up_bps: u16,
    start_time: i64,
    rules_tag: u8,
) -> CreateMarketParams {
    let mut p = CreateMarketParams {
        market_id: [0u8; 32],
        kind: MarketKind::TrendBinary,
        start_time,
        cutoff_time: start_time + 3_600,
        end_time: start_time + 7_200,
        dispute_window: MIN_DISPUTE_WINDOW,
        source_timeout: MIN_SOURCE_TIMEOUT,
        twap_window: 3_600,
        seed,
        initial_prob_up_bps: prob_up_bps,
        rules_hash: [rules_tag; 32],
    };
    p.market_id = compute_market_id(&p);
    p
}

#[test]
fn test_full_cycle_price_market() {
    let mut env = TestEnv::new(2_000 * ONE_USDC, 500 * ONE_USDC, 1_000 * ONE_USDC);
    let params = build_price_1h_params(100 * ONE_USDC, BASE_TS, 1);
    let (market, _) = market_pda(&params.market_id);

    let meta = env.create_market(params, Some(env.pyth_feed)).unwrap();
    let created_evt: MarketCreated = find_anchor_event(&meta).expect("MarketCreated event");
    assert_eq!(created_evt.start_price, 9_500_000_000_000);
    assert_eq!(created_evt.start_price_expo, -8);

    // Move past opening fee decay (120s) to verify clean base fee 100 bps
    set_clock(&mut env.svm, BASE_TS + 200);

    // Arbitrary wallet A & B (no Agent Gate anywhere)
    let (trader_a, ata_a) = env.new_trader(500 * ONE_USDC);
    let (trader_b, ata_b) = env.new_trader(500 * ONE_USDC);

    let buy_a_meta = env
        .buy(market, &trader_a, ata_a, OUTCOME_UP, 10 * ONE_USDC, 1)
        .unwrap();
    let trade_a: TradeExecuted = find_anchor_event(&buy_a_meta).expect("TradeExecuted A");
    assert!(trade_a.is_buy);
    assert_eq!(trade_a.fee_amount, 100_000); // 1% of 10 USDC

    env.buy(market, &trader_b, ata_b, OUTCOME_DOWN, 15 * ONE_USDC, 1)
        .unwrap();

    let (pos_a_key, _) = position_pda(&market, &trader_a.pubkey());
    let pos_a = Position::try_deserialize(&mut env.svm.get_account(&pos_a_key).unwrap().data.as_slice()).unwrap();
    assert!(pos_a.shares_up > 10 * ONE_USDC);

    // Partial sell for trader A
    let partial = pos_a.shares_up / 2;
    let sell_meta = env
        .sell(market, &trader_a, ata_a, OUTCOME_UP, partial, 1)
        .unwrap();
    let sell_evt: TradeExecuted = find_anchor_event(&sell_meta).expect("TradeExecuted partial sell");
    assert!(!sell_evt.is_buy);

    // Full exit via FULL_EXIT_SENTINEL (u64::MAX) for trader A
    env.sell(market, &trader_a, ata_a, OUTCOME_UP, FULL_EXIT_SENTINEL, 1)
        .unwrap();

    // Full exit via exact held shares for trader B
    let (pos_b_key, _) = position_pda(&market, &trader_b.pubkey());
    let pos_b = Position::try_deserialize(&mut env.svm.get_account(&pos_b_key).unwrap().data.as_slice()).unwrap();
    env.sell(market, &trader_b, ata_b, OUTCOME_DOWN, pos_b.shares_down, 1)
        .unwrap();

    // Verify Config solvency & Market share conservation hold after full cycle
    let (config_key, _) = config_pda();
    let (vault_key, _) = vault_pda();
    let cfg = Config::try_deserialize(&mut env.svm.get_account(&config_key).unwrap().data.as_slice()).unwrap();
    let mkt = Market::try_deserialize(&mut env.svm.get_account(&market).unwrap().data.as_slice()).unwrap();
    let vault_tokens = read_token_amount(&env.svm, &vault_key);

    assert_eq!(cfg.vault_balance, 900 * ONE_USDC);
    assert_eq!(mkt.shares_outstanding_up, 0);
    assert_eq!(mkt.shares_outstanding_down, 0);
    mkt.assert_invariants().unwrap();
    cfg.assert_solvency(vault_tokens).unwrap();
}

#[test]
fn test_trend_market_unbalanced_seed_and_bounds() {
    let mut env = TestEnv::new(2_000 * ONE_USDC, 500 * ONE_USDC, 1_000 * ONE_USDC);

    // Lean seed (< 100 USDC): 70/30 allowed
    let good_lean = build_trend_params(50 * ONE_USDC, 7_000, BASE_TS, 1);
    env.create_market(good_lean, None).unwrap();
    let (mkt_key, _) = market_pda(&good_lean.market_id);
    let mkt = Market::try_deserialize(&mut env.svm.get_account(&mkt_key).unwrap().data.as_slice()).unwrap();
    assert!(mkt.vault_shares_up > 0);
    assert_eq!(mkt.vault_shares_down, 0);

    // Lean seed (< 100 USDC): 14% rejected
    let bad_lean = build_trend_params(50 * ONE_USDC, 1_400, BASE_TS, 2);
    assert!(env.create_market(bad_lean, None).is_err());

    // Deep seed (>= 100 USDC): 10% allowed (R_down = 100, R_up = 11.11 >= R_min 5)
    let good_deep = build_trend_params(100 * ONE_USDC, 9_000, BASE_TS, 3);
    env.create_market(good_deep, None).unwrap();

    // Deep seed (>= 100 USDC): 9% rejected
    let bad_deep = build_trend_params(100 * ONE_USDC, 9_100, BASE_TS, 4);
    assert!(env.create_market(bad_deep, None).is_err());
}

#[test]
fn test_position_cap_and_sell_relief() {
    let mut env = TestEnv::new(5_000 * ONE_USDC, 500 * ONE_USDC, 2_000 * ONE_USDC);

    // 40 USDC seed -> cap = min(1.5 * 40, 500) = 60 USDC
    let small_params = build_trend_params(40 * ONE_USDC, 5_000, BASE_TS, 10);
    let (small_mkt, _) = market_pda(&small_params.market_id);
    env.create_market(small_params, None).unwrap();

    let (trader, ata) = env.new_trader(1_000 * ONE_USDC);
    env.buy(small_mkt, &trader, ata, OUTCOME_UP, 40 * ONE_USDC, 1)
        .unwrap();

    // 40 + 21 = 61 > 60 -> rejected
    assert!(env
        .buy(small_mkt, &trader, ata, OUTCOME_UP, 21 * ONE_USDC, 1)
        .is_err());

    // Sell partial (15 USDC shares) to reduce net_cost_basis, freeing cap headroom
    env.sell(small_mkt, &trader, ata, OUTCOME_UP, 15 * ONE_USDC, 1)
        .unwrap();

    // Now re-buying 21 USDC succeeds within cap!
    env.buy(small_mkt, &trader, ata, OUTCOME_UP, 21 * ONE_USDC, 1)
        .unwrap();

    // 400 USDC seed -> hard cap 500 USDC (not 600)
    let large_params = build_trend_params(400 * ONE_USDC, 5_000, BASE_TS, 11);
    let (large_mkt, _) = market_pda(&large_params.market_id);
    env.create_market(large_params, None).unwrap();

    env.buy(large_mkt, &trader, ata, OUTCOME_UP, 500 * ONE_USDC, 1)
        .unwrap();
    assert!(env
        .buy(large_mkt, &trader, ata, OUTCOME_UP, ONE_USDC, 1)
        .is_err());
}

#[test]
fn test_min_trade_and_full_exit_exemption() {
    let mut env = TestEnv::new(2_000 * ONE_USDC, 500 * ONE_USDC, 1_000 * ONE_USDC);
    let params = build_trend_params(100 * ONE_USDC, 5_000, BASE_TS, 20);
    let (mkt, _) = market_pda(&params.market_id);
    env.create_market(params, None).unwrap();

    let (trader, ata) = env.new_trader(100 * ONE_USDC);

    // Below 1 USDC buy fails
    assert!(env
        .buy(mkt, &trader, ata, OUTCOME_UP, ONE_USDC - 1, 1)
        .is_err());

    // Buy 2 USDC UP
    env.buy(mkt, &trader, ata, OUTCOME_UP, 2 * ONE_USDC, 1)
        .unwrap();

    let (pos_key, _) = position_pda(&mkt, &trader.pubkey());
    let pos = Position::try_deserialize(&mut env.svm.get_account(&pos_key).unwrap().data.as_slice()).unwrap();

    // Partial sell yielding < 1 USDC fails
    assert!(env
        .sell(mkt, &trader, ata, OUTCOME_UP, 500_000, 1)
        .is_err());

    // Reduce position via >=1 USDC partial sell leaving < 1 USDC value, then full exit succeeds
    let first_exit = pos.shares_up - 400_000;
    env.sell(mkt, &trader, ata, OUTCOME_UP, first_exit, 1)
        .unwrap();

    env.sell(mkt, &trader, ata, OUTCOME_UP, FULL_EXIT_SENTINEL, 1)
        .unwrap();
    let pos_after = Position::try_deserialize(&mut env.svm.get_account(&pos_key).unwrap().data.as_slice()).unwrap();
    assert_eq!(pos_after.shares_up, 0);
}

#[test]
fn test_fee_ceil_opening_dynamic_and_cutoff() {
    let mut env = TestEnv::new(2_000 * ONE_USDC, 500 * ONE_USDC, 1_000 * ONE_USDC);
    let price_params = build_price_1h_params(100 * ONE_USDC, BASE_TS, 30);
    let (price_mkt, _) = market_pda(&price_params.market_id);
    let pyth_feed = env.pyth_feed;
    env.create_market(price_params, Some(pyth_feed)).unwrap();

    let (trader, ata) = env.new_trader(500 * ONE_USDC);

    // At start_time: Price1h charges 2.5% (250 bps) opening fee
    let m0 = env
        .buy(price_mkt, &trader, ata, OUTCOME_UP, 10 * ONE_USDC, 1)
        .unwrap();
    let e0: TradeExecuted = find_anchor_event(&m0).unwrap();
    assert_eq!(e0.fee_amount, 250_000);

    // After 120s opening window ends: micro-trade 1_000_001 @ 100 bps -> ceil = 10_001
    set_clock(&mut env.svm, BASE_TS + 120);
    let m1 = env
        .buy(price_mkt, &trader, ata, OUTCOME_UP, ONE_USDC + 1, 1)
        .unwrap();
    let e1: TradeExecuted = find_anchor_event(&m1).unwrap();
    assert_eq!(e1.fee_amount, 10_001);

    // Halfway through 15-min dynamic ramp (cutoff - 450s): 200 bps (2%)
    set_clock(&mut env.svm, price_params.cutoff_time - 450);
    let m2 = env
        .buy(price_mkt, &trader, ata, OUTCOME_DOWN, 10 * ONE_USDC, 1)
        .unwrap();
    let e2: TradeExecuted = find_anchor_event(&m2).unwrap();
    assert_eq!(e2.fee_amount, 200_000);

    // At cutoff_time: both buy and sell fail with TradingClosed
    set_clock(&mut env.svm, price_params.cutoff_time);
    assert!(env
        .buy(price_mkt, &trader, ata, OUTCOME_UP, ONE_USDC, 1)
        .is_err());
    assert!(env
        .sell(price_mkt, &trader, ata, OUTCOME_UP, ONE_USDC, 1)
        .is_err());
}

#[test]
fn test_pyth_oracle_validation() {
    let mut env = TestEnv::new(2_000 * ONE_USDC, 500 * ONE_USDC, 1_000 * ONE_USDC);

    // 1. Stale publish_time (> 60s old)
    let stale_feed = Pubkey::new_unique();
    write_mock_pyth(
        &mut env.svm,
        stale_feed,
        PYTH_RECEIVER_PROGRAM_ID,
        PYTH_PRICE_UPDATE_V2_DISCRIMINATOR,
        1,
        PYTH_BTC_USD_FEED_ID,
        9_500_000_000_000,
        50_000_000,
        -8,
        BASE_TS - 61,
    );
    let p1 = build_price_1h_params(50 * ONE_USDC, BASE_TS, 41);
    assert!(env.create_market(p1, Some(stale_feed)).is_err());

    // 2. Non-positive price (<= 0)
    let zero_feed = Pubkey::new_unique();
    write_mock_pyth(
        &mut env.svm,
        zero_feed,
        PYTH_RECEIVER_PROGRAM_ID,
        PYTH_PRICE_UPDATE_V2_DISCRIMINATOR,
        1,
        PYTH_BTC_USD_FEED_ID,
        0,
        1,
        -8,
        BASE_TS - 2,
    );
    let p2 = build_price_1h_params(50 * ONE_USDC, BASE_TS, 42);
    assert!(env.create_market(p2, Some(zero_feed)).is_err());

    // 3. Confidence interval too wide (> 1% = 100 bps)
    let wide_conf_feed = Pubkey::new_unique();
    write_mock_pyth(
        &mut env.svm,
        wide_conf_feed,
        PYTH_RECEIVER_PROGRAM_ID,
        PYTH_PRICE_UPDATE_V2_DISCRIMINATOR,
        1,
        PYTH_BTC_USD_FEED_ID,
        10_000,
        101,
        -8,
        BASE_TS - 2,
    );
    let p3 = build_price_1h_params(50 * ONE_USDC, BASE_TS, 43);
    assert!(env.create_market(p3, Some(wide_conf_feed)).is_err());

    // 4. Wrong owner program (spoofed feed account)
    let spoof_feed = Pubkey::new_unique();
    write_mock_pyth(
        &mut env.svm,
        spoof_feed,
        system_program::ID,
        PYTH_PRICE_UPDATE_V2_DISCRIMINATOR,
        1,
        PYTH_BTC_USD_FEED_ID,
        9_500_000_000_000,
        50_000_000,
        -8,
        BASE_TS - 2,
    );
    let p4 = build_price_1h_params(50 * ONE_USDC, BASE_TS, 44);
    assert!(env.create_market(p4, Some(spoof_feed)).is_err());

    // 5. Wrong verification level (Partial = 0)
    let partial_feed = Pubkey::new_unique();
    write_mock_pyth(
        &mut env.svm,
        partial_feed,
        PYTH_RECEIVER_PROGRAM_ID,
        PYTH_PRICE_UPDATE_V2_DISCRIMINATOR,
        0,
        PYTH_BTC_USD_FEED_ID,
        9_500_000_000_000,
        50_000_000,
        -8,
        BASE_TS - 2,
    );
    let p5 = build_price_1h_params(50 * ONE_USDC, BASE_TS, 45);
    assert!(env.create_market(p5, Some(partial_feed)).is_err());
}

#[test]
fn test_leaky_bucket_and_unstoppable_sell() {
    let mut env = TestEnv::new(100 * ONE_USDC, 100 * ONE_USDC, 500 * ONE_USDC);

    // First 60 USDC market consumes 60 / 100 rolling cap
    let p1 = build_trend_params(60 * ONE_USDC, 5_000, BASE_TS, 50);
    let (mkt1, _) = market_pda(&p1.market_id);
    env.create_market(p1, None).unwrap();

    // Immediate second 60 USDC market fails LeakyBucketExceeded (60 + 60 > 100)
    let p2 = build_trend_params(60 * ONE_USDC, 5_000, BASE_TS, 51);
    assert!(env.create_market(p2, None).is_err());

    let (trader, ata) = env.new_trader(100 * ONE_USDC);
    env.buy(mkt1, &trader, ata, OUTCOME_UP, 10 * ONE_USDC, 1)
        .unwrap();

    // Advance clock 3.5 days: half the leaky bucket (50 USDC) recovers -> used becomes 10 -> 60 works!
    set_clock(&mut env.svm, BASE_TS + 302_400);
    let p3 = build_trend_params(60 * ONE_USDC, 5_000, BASE_TS + 302_400, 52);
    env.create_market(p3, None).unwrap();

    // Reset clock into mkt1 trading window & simulate protocol paused = true in Config:
    // buy must fail, while sell remains unstoppable!
    set_clock(&mut env.svm, BASE_TS + 300);
    let (cfg_key, _) = config_pda();
    let mut cfg_acc = env.svm.get_account(&cfg_key).unwrap();
    let mut cfg_state = Config::try_deserialize(&mut cfg_acc.data.as_slice()).unwrap();
    cfg_state.paused = true;
    let mut new_data = Vec::new();
    new_data.extend_from_slice(Config::DISCRIMINATOR);
    anchor_lang::AnchorSerialize::serialize(&cfg_state, &mut new_data).unwrap();
    cfg_acc.data = new_data;
    env.svm.set_account(cfg_key, cfg_acc).unwrap();

    assert!(env
        .buy(mkt1, &trader, ata, OUTCOME_UP, 5 * ONE_USDC, 1)
        .is_err());

    env.sell(mkt1, &trader, ata, OUTCOME_UP, FULL_EXIT_SENTINEL, 1)
        .unwrap();
}
