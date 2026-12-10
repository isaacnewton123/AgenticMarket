use agentic_market::{
    constants::{
        ARBITER_TIMEOUT, BALANCED_PROB_BPS, CONFIG_SEED, FALLBACK_PROPOSE_DELAY,
        FULL_EXIT_SENTINEL, MARKET_SEED, MIN_DISPUTE_WINDOW, MIN_SOURCE_TIMEOUT, OUTCOME_DOWN,
        OUTCOME_UP, OUTCOME_VOID, PAUSE_EXPIRY, PERIOD_1H, PERIOD_4H, POSITION_SEED,
        PRICE_RING_SEED, PYTH_BTC_USD_FEED_ID, PYTH_PRICE_UPDATE_V2_DISCRIMINATOR,
        PYTH_RECEIVER_PROGRAM_ID, PYTH_SOL_USD_FEED_ID, RAPID_VOID_WINDOW, UNIT, USDC_DECIMALS,
        VAULT_SEED,
    },
    events::{
        ConfigInitialized, MarketArbitrated, MarketCreated, MarketFinalized, MarketSwept,
        MarketVoided, OutcomeDisputed, OutcomeProposed, PositionRedeemed, PriceCheckpointPosted,
        PriceFeedsUpdatedEvent, RolesUpdatedEvent, TradeExecuted, VaultFunded,
    },
    instructions::{UpdatePriceFeedsParams, UpdateRolesParams},
    state::{
        compute_market_id, Config, CreateMarketParams, InitializeParams, Market, MarketKind,
        MarketState, Position, PriceRing,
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
const BASE_TS: i64 = 1_760_000_400; // Divisible by 3600 (1h)

fn token_program_id() -> Pubkey {
    anchor_spl::token::ID
}

fn config_pda() -> (Pubkey, u8) {
    Pubkey::find_program_address(&[CONFIG_SEED], &agentic_market::id())
}

fn vault_pda() -> (Pubkey, u8) {
    Pubkey::find_program_address(&[VAULT_SEED], &agentic_market::id())
}

fn price_ring_pda(market: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[PRICE_RING_SEED, market.as_ref()], &agentic_market::id())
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
        supply: 10_000_000_000_000,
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

#[derive(Clone, Copy)]
struct MockPythSpec {
    owner: Pubkey,
    discriminator: [u8; 8],
    verification_level: u8,
    feed_id: [u8; 32],
    price: i64,
    conf: u64,
    exponent: i32,
    publish_time: i64,
}

type TxResult = Result<TransactionMetadata, Box<FailedTransactionMetadata>>;

fn write_mock_pyth(svm: &mut LiteSVM, pubkey: Pubkey, spec: MockPythSpec) {
    let mut data: Vec<u8> = Vec::from([0u8; 134]);
    data[0..8].copy_from_slice(&spec.discriminator);
    data[40] = spec.verification_level;
    data[41..73].copy_from_slice(&spec.feed_id);
    data[73..81].copy_from_slice(&spec.price.to_le_bytes());
    data[81..89].copy_from_slice(&spec.conf.to_le_bytes());
    data[89..93].copy_from_slice(&spec.exponent.to_le_bytes());
    data[93..101].copy_from_slice(&spec.publish_time.to_le_bytes());
    data[101..109].copy_from_slice(&spec.publish_time.saturating_sub(1).to_le_bytes());
    data[109..117].copy_from_slice(&spec.price.to_le_bytes());
    data[117..125].copy_from_slice(&spec.conf.to_le_bytes());
    data[125..133].copy_from_slice(&100u64.to_le_bytes());
    let lamports = svm.minimum_balance_for_rent_exemption(data.len());
    svm.set_account(
        pubkey,
        Account {
            lamports,
            data,
            owner: spec.owner,
            executable: false,
            rent_epoch: 0,
        },
    )
    .unwrap();
}

fn send_ix(svm: &mut LiteSVM, ix: Instruction, payer: &Keypair, signers: &[&Keypair]) -> TxResult {
    svm.expire_blockhash();
    let blockhash = svm.latest_blockhash();
    let msg = Message::new_with_blockhash(&[ix], Some(&payer.pubkey()), &blockhash);
    let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(msg), signers).unwrap();
    svm.send_transaction(tx).map_err(Box::new)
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
    keeper: Keypair,
    resolver: Keypair,
    resolver_usdc: Pubkey,
    arbiter: Keypair,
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
        let keeper = Keypair::new();
        let resolver = Keypair::new();
        let arbiter = Keypair::new();
        for kp in [&authority, &keeper, &resolver, &arbiter] {
            svm.airdrop(&kp.pubkey(), 10_000_000_000).unwrap();
        }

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

        let resolver_usdc = Pubkey::new_unique();
        create_spl_token_account(
            &mut svm,
            resolver_usdc,
            usdc_mint,
            resolver.pubkey(),
            10_000 * ONE_USDC,
        );

        let pyth_feed = Pubkey::new_unique();
        write_mock_pyth(
            &mut svm,
            pyth_feed,
            MockPythSpec {
                owner: PYTH_RECEIVER_PROGRAM_ID,
                discriminator: PYTH_PRICE_UPDATE_V2_DISCRIMINATOR,
                verification_level: 1,
                feed_id: PYTH_BTC_USD_FEED_ID,
                price: 9_500_000_000_000, // $95,000.00 @ expo -8
                conf: 50_000_000,
                exponent: -8,
                publish_time: BASE_TS - 5,
            },
        );

        let (config, _) = config_pda();
        let (vault, _) = vault_pda();
        let init_ix = Instruction::new_with_bytes(
            agentic_market::id(),
            &agentic_market::instruction::Initialize {
                params: InitializeParams {
                    keeper: keeper.pubkey(),
                    resolver: resolver.pubkey(),
                    arbiter: arbiter.pubkey(),
                    pyth_btc_feed_id: PYTH_BTC_USD_FEED_ID,
                    max_outflow_per_window: max_outflow,
                    max_seed_per_market: max_seed,
                    feed_max_staleness: 60,
                    price_heartbeat_secs: 120,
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
        assert_eq!(init_evt.keeper, keeper.pubkey());
        assert_eq!(init_evt.resolver, resolver.pubkey());
        assert_eq!(init_evt.arbiter, arbiter.pubkey());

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
            keeper,
            resolver,
            resolver_usdc,
            arbiter,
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

    fn update_pyth(&mut self, price: i64, conf: u64, expo: i32, publish_time: i64) {
        let feed = self.pyth_feed;
        write_mock_pyth(
            &mut self.svm,
            feed,
            MockPythSpec {
                owner: PYTH_RECEIVER_PROGRAM_ID,
                discriminator: PYTH_PRICE_UPDATE_V2_DISCRIMINATOR,
                verification_level: 1,
                feed_id: PYTH_BTC_USD_FEED_ID,
                price,
                conf,
                exponent: expo,
                publish_time,
            },
        );
    }

    fn post_checkpoint_as(
        &mut self,
        signer: &Keypair,
        market: Pubkey,
        pyth_account: Pubkey,
    ) -> TxResult {
        let (config, _) = config_pda();
        let (ring, _) = price_ring_pda(&market);
        let ix = Instruction::new_with_bytes(
            agentic_market::id(),
            &agentic_market::instruction::PostPriceCheckpoint {}.data(),
            agentic_market::accounts::PostPriceCheckpoint {
                keeper: signer.pubkey(),
                config,
                market,
                price_ring: ring,
                pyth_price_update: pyth_account,
            }
            .to_account_metas(None),
        );
        send_ix(&mut self.svm, ix, signer, &[signer])
    }

    fn create_market(&mut self, params: CreateMarketParams, pyth_opt: Option<Pubkey>) -> TxResult {
        let (config, _) = config_pda();
        let (vault, _) = vault_pda();
        let (market, _) = market_pda(&params.market_id);
        let (ring, _) = price_ring_pda(&market);
        let ix = Instruction::new_with_bytes(
            agentic_market::id(),
            &agentic_market::instruction::CreateMarket { params }.data(),
            agentic_market::accounts::CreateMarket {
                authority: self.authority.pubkey(),
                config,
                vault_token_account: vault,
                market,
                price_ring: ring,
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
    ) -> TxResult {
        let is_price_market = self
            .svm
            .get_account(&market)
            .and_then(|acc| Market::try_deserialize(&mut acc.data.as_slice()).ok())
            .map(|m| matches!(m.kind, MarketKind::Price1h | MarketKind::Price4h))
            .unwrap_or(false);

        let pyth_opt = if is_price_market {
            let now = self.svm.get_sysvar::<Clock>().unix_timestamp;
            if let Some(acc) = self.svm.get_account(&self.pyth_feed) {
                if acc.data.len() >= 101 {
                    let price = i64::from_le_bytes(acc.data[73..81].try_into().unwrap());
                    let conf = u64::from_le_bytes(acc.data[81..89].try_into().unwrap());
                    let expo = i32::from_le_bytes(acc.data[89..93].try_into().unwrap());
                    let pub_ts = i64::from_le_bytes(acc.data[93..101].try_into().unwrap());
                    if now.saturating_sub(pub_ts) > 60 {
                        self.update_pyth(price, conf, expo, now - 1);
                    }
                }
            }
            Some(self.pyth_feed)
        } else {
            None
        };

        self.buy_with_pyth(
            market,
            trader,
            trader_usdc,
            outcome,
            collateral_in,
            min_shares_out,
            pyth_opt,
        )
    }

    #[allow(clippy::too_many_arguments)]
    fn buy_with_pyth(
        &mut self,
        market: Pubkey,
        trader: &Keypair,
        trader_usdc: Pubkey,
        outcome: u8,
        collateral_in: u64,
        min_shares_out: u64,
        pyth_price_update: Option<Pubkey>,
    ) -> TxResult {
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
                pyth_price_update,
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
    ) -> TxResult {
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

    fn close_trading(&mut self, caller: &Keypair, market: Pubkey) -> TxResult {
        let (config, _) = config_pda();
        let ix = Instruction::new_with_bytes(
            agentic_market::id(),
            &agentic_market::instruction::CloseTrading {}.data(),
            agentic_market::accounts::CloseTrading {
                caller: caller.pubkey(),
                config,
                market,
            }
            .to_account_metas(None),
        );
        send_ix(&mut self.svm, ix, caller, &[caller])
    }

    fn propose_outcome(
        &mut self,
        proposer: &Keypair,
        proposer_usdc: Pubkey,
        market: Pubkey,
        outcome: u8,
        evidence_hash: &str,
        include_ring: bool,
    ) -> TxResult {
        let (config, _) = config_pda();
        let (vault, _) = vault_pda();
        let (ring, _) = price_ring_pda(&market);
        let ix = Instruction::new_with_bytes(
            agentic_market::id(),
            &agentic_market::instruction::ProposeOutcome {
                outcome,
                evidence_hash: evidence_hash.to_string(),
            }
            .data(),
            agentic_market::accounts::ProposeOutcome {
                proposer: proposer.pubkey(),
                config,
                market,
                usdc_mint: self.usdc_mint,
                proposer_usdc,
                vault_token_account: vault,
                price_ring: if include_ring { Some(ring) } else { None },
                token_program: token_program_id(),
            }
            .to_account_metas(None),
        );
        send_ix(&mut self.svm, ix, proposer, &[proposer])
    }

    fn dispute(
        &mut self,
        disputer: &Keypair,
        disputer_usdc: Pubkey,
        market: Pubkey,
        counter_evidence_hash: &str,
    ) -> TxResult {
        let (config, _) = config_pda();
        let (vault, _) = vault_pda();
        let ix = Instruction::new_with_bytes(
            agentic_market::id(),
            &agentic_market::instruction::Dispute {
                counter_evidence_hash: counter_evidence_hash.to_string(),
            }
            .data(),
            agentic_market::accounts::Dispute {
                disputer: disputer.pubkey(),
                config,
                market,
                usdc_mint: self.usdc_mint,
                disputer_usdc,
                vault_token_account: vault,
                token_program: token_program_id(),
            }
            .to_account_metas(None),
        );
        send_ix(&mut self.svm, ix, disputer, &[disputer])
    }

    fn arbitrate(
        &mut self,
        arbiter: &Keypair,
        market: Pubkey,
        proposer_usdc: Pubkey,
        disputer_usdc: Pubkey,
        ruling_outcome: u8,
        refund_both_bonds: bool,
    ) -> TxResult {
        let (config, _) = config_pda();
        let (vault, _) = vault_pda();
        let ix = Instruction::new_with_bytes(
            agentic_market::id(),
            &agentic_market::instruction::Arbitrate {
                ruling_outcome,
                refund_both_bonds,
            }
            .data(),
            agentic_market::accounts::Arbitrate {
                arbiter: arbiter.pubkey(),
                config,
                market,
                usdc_mint: self.usdc_mint,
                vault_token_account: vault,
                proposer_usdc,
                disputer_usdc,
                token_program: token_program_id(),
            }
            .to_account_metas(None),
        );
        send_ix(&mut self.svm, ix, arbiter, &[arbiter])
    }

    fn finalize_and_sweep(
        &mut self,
        caller: &Keypair,
        market: Pubkey,
        proposer_usdc: Option<Pubkey>,
        disputer_usdc: Option<Pubkey>,
    ) -> TxResult {
        let (config, _) = config_pda();
        let (vault, _) = vault_pda();
        let ix = Instruction::new_with_bytes(
            agentic_market::id(),
            &agentic_market::instruction::FinalizeAndSweep {}.data(),
            agentic_market::accounts::FinalizeAndSweep {
                caller: caller.pubkey(),
                config,
                market,
                usdc_mint: self.usdc_mint,
                vault_token_account: vault,
                proposer_usdc,
                disputer_usdc,
                token_program: token_program_id(),
            }
            .to_account_metas(None),
        );
        send_ix(&mut self.svm, ix, caller, &[caller])
    }

    fn redeem(&mut self, trader: &Keypair, trader_usdc: Pubkey, market: Pubkey) -> TxResult {
        let (config, _) = config_pda();
        let (vault, _) = vault_pda();
        let (position, _) = position_pda(&market, &trader.pubkey());
        let ix = Instruction::new_with_bytes(
            agentic_market::id(),
            &agentic_market::instruction::Redeem {}.data(),
            agentic_market::accounts::Redeem {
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

    fn redeem_void(&mut self, trader: &Keypair, trader_usdc: Pubkey, market: Pubkey) -> TxResult {
        let (config, _) = config_pda();
        let (vault, _) = vault_pda();
        let (position, _) = position_pda(&market, &trader.pubkey());
        let ix = Instruction::new_with_bytes(
            agentic_market::id(),
            &agentic_market::instruction::RedeemVoid {}.data(),
            agentic_market::accounts::RedeemVoid {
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

    fn pause(&mut self, authority: &Keypair, market: Option<Pubkey>) -> TxResult {
        let (config, _) = config_pda();
        let ix = Instruction::new_with_bytes(
            agentic_market::id(),
            &agentic_market::instruction::Pause {}.data(),
            agentic_market::accounts::Pause {
                authority: authority.pubkey(),
                config,
                market,
            }
            .to_account_metas(None),
        );
        send_ix(&mut self.svm, ix, authority, &[authority])
    }

    fn unpause(&mut self, authority: &Keypair, market: Option<Pubkey>) -> TxResult {
        let (config, _) = config_pda();
        let ix = Instruction::new_with_bytes(
            agentic_market::id(),
            &agentic_market::instruction::Unpause {}.data(),
            agentic_market::accounts::Unpause {
                authority: authority.pubkey(),
                config,
                market,
            }
            .to_account_metas(None),
        );
        send_ix(&mut self.svm, ix, authority, &[authority])
    }

    fn update_roles(&mut self, signer: &Keypair, params: UpdateRolesParams) -> TxResult {
        let (config, _) = config_pda();
        let ix = Instruction::new_with_bytes(
            agentic_market::id(),
            &agentic_market::instruction::UpdateRoles { params }.data(),
            agentic_market::accounts::UpdateRoles {
                authority: signer.pubkey(),
                config,
            }
            .to_account_metas(None),
        );
        send_ix(&mut self.svm, ix, signer, &[signer])
    }

    fn update_price_feeds(&mut self, signer: &Keypair, params: UpdatePriceFeedsParams) -> TxResult {
        let (config, _) = config_pda();
        let ix = Instruction::new_with_bytes(
            agentic_market::id(),
            &agentic_market::instruction::UpdatePriceFeeds { params }.data(),
            agentic_market::accounts::UpdatePriceFeeds {
                authority: signer.pubkey(),
                config,
            }
            .to_account_metas(None),
        );
        send_ix(&mut self.svm, ix, signer, &[signer])
    }

    fn post_checkpoint_as_with_pyth(
        &mut self,
        signer: &Keypair,
        market: Pubkey,
        pyth_price_update: Pubkey,
    ) -> TxResult {
        let (config, _) = config_pda();
        let (price_ring, _) = price_ring_pda(&market);
        let ix = Instruction::new_with_bytes(
            agentic_market::id(),
            &agentic_market::instruction::PostPriceCheckpoint {}.data(),
            agentic_market::accounts::PostPriceCheckpoint {
                keeper: signer.pubkey(),
                config,
                market,
                price_ring,
                pyth_price_update,
            }
            .to_account_metas(None),
        );
        send_ix(&mut self.svm, ix, signer, &[signer])
    }

    fn assert_global_solvency(&self) -> Config {
        let (config_key, _) = config_pda();
        let (vault_key, _) = vault_pda();
        let cfg = Config::try_deserialize(
            &mut self.svm.get_account(&config_key).unwrap().data.as_slice(),
        )
        .unwrap();
        let vault_tokens = read_token_amount(&self.svm, &vault_key);
        cfg.assert_solvency(vault_tokens).unwrap();
        cfg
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

// =========================================================================
// PHASE 1 TESTS (RETAINED & GREEN)
// =========================================================================

#[test]
fn test_full_cycle_price_market() {
    let mut env = TestEnv::new(2_000 * ONE_USDC, 500 * ONE_USDC, 1_000 * ONE_USDC);
    let params = build_price_1h_params(100 * ONE_USDC, BASE_TS, 1);
    let (market, _) = market_pda(&params.market_id);

    let meta = env.create_market(params, Some(env.pyth_feed)).unwrap();
    let created_evt: MarketCreated = find_anchor_event(&meta).expect("MarketCreated event");
    assert_eq!(created_evt.start_price, 9_500_000_000_000);
    assert_eq!(created_evt.start_price_expo, -8);

    set_clock(&mut env.svm, BASE_TS + 200);

    let (trader_a, ata_a) = env.new_trader(500 * ONE_USDC);
    let (trader_b, ata_b) = env.new_trader(500 * ONE_USDC);

    let buy_a_meta = env
        .buy(market, &trader_a, ata_a, OUTCOME_UP, 10 * ONE_USDC, 1)
        .unwrap();
    let trade_a: TradeExecuted = find_anchor_event(&buy_a_meta).expect("TradeExecuted A");
    assert!(trade_a.is_buy);
    assert_eq!(trade_a.fee_amount, 100_000);

    env.buy(market, &trader_b, ata_b, OUTCOME_DOWN, 15 * ONE_USDC, 1)
        .unwrap();

    let (pos_a_key, _) = position_pda(&market, &trader_a.pubkey());
    let pos_a =
        Position::try_deserialize(&mut env.svm.get_account(&pos_a_key).unwrap().data.as_slice())
            .unwrap();
    assert!(pos_a.shares_up > 10 * ONE_USDC);

    let partial = pos_a.shares_up / 2;
    let sell_meta = env
        .sell(market, &trader_a, ata_a, OUTCOME_UP, partial, 1)
        .unwrap();
    let sell_evt: TradeExecuted = find_anchor_event(&sell_meta).expect("TradeExecuted sell");
    assert!(!sell_evt.is_buy);

    env.sell(market, &trader_a, ata_a, OUTCOME_UP, FULL_EXIT_SENTINEL, 1)
        .unwrap();

    let (pos_b_key, _) = position_pda(&market, &trader_b.pubkey());
    let pos_b =
        Position::try_deserialize(&mut env.svm.get_account(&pos_b_key).unwrap().data.as_slice())
            .unwrap();
    env.sell(market, &trader_b, ata_b, OUTCOME_DOWN, pos_b.shares_down, 1)
        .unwrap();

    let cfg = env.assert_global_solvency();
    let mkt = Market::try_deserialize(&mut env.svm.get_account(&market).unwrap().data.as_slice())
        .unwrap();
    assert_eq!(cfg.vault_balance, 900 * ONE_USDC);
    assert_eq!(mkt.shares_outstanding_up, 0);
    assert_eq!(mkt.shares_outstanding_down, 0);
    mkt.assert_invariants().unwrap();
}

#[test]
fn test_trend_market_unbalanced_seed_and_bounds() {
    let mut env = TestEnv::new(2_000 * ONE_USDC, 500 * ONE_USDC, 1_000 * ONE_USDC);

    let good_lean = build_trend_params(50 * ONE_USDC, 7_000, BASE_TS, 1);
    env.create_market(good_lean, None).unwrap();
    let (mkt_key, _) = market_pda(&good_lean.market_id);
    let mkt = Market::try_deserialize(&mut env.svm.get_account(&mkt_key).unwrap().data.as_slice())
        .unwrap();
    assert!(mkt.vault_shares_up > 0);
    assert_eq!(mkt.vault_shares_down, 0);

    let bad_lean = build_trend_params(50 * ONE_USDC, 1_400, BASE_TS, 2);
    assert!(env.create_market(bad_lean, None).is_err());

    let good_deep = build_trend_params(100 * ONE_USDC, 9_000, BASE_TS, 3);
    env.create_market(good_deep, None).unwrap();

    let bad_deep = build_trend_params(100 * ONE_USDC, 9_100, BASE_TS, 4);
    assert!(env.create_market(bad_deep, None).is_err());
}

#[test]
fn test_position_cap_and_sell_relief() {
    let mut env = TestEnv::new(5_000 * ONE_USDC, 500 * ONE_USDC, 2_000 * ONE_USDC);

    let small_params = build_trend_params(40 * ONE_USDC, 5_000, BASE_TS, 10);
    let (small_mkt, _) = market_pda(&small_params.market_id);
    env.create_market(small_params, None).unwrap();

    let (trader, ata) = env.new_trader(1_000 * ONE_USDC);
    env.buy(small_mkt, &trader, ata, OUTCOME_UP, 40 * ONE_USDC, 1)
        .unwrap();

    assert!(env
        .buy(small_mkt, &trader, ata, OUTCOME_UP, 21 * ONE_USDC, 1)
        .is_err());

    env.sell(small_mkt, &trader, ata, OUTCOME_UP, 15 * ONE_USDC, 1)
        .unwrap();

    env.buy(small_mkt, &trader, ata, OUTCOME_UP, 21 * ONE_USDC, 1)
        .unwrap();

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

    assert!(env
        .buy(mkt, &trader, ata, OUTCOME_UP, ONE_USDC - 1, 1)
        .is_err());

    env.buy(mkt, &trader, ata, OUTCOME_UP, 2 * ONE_USDC, 1)
        .unwrap();

    let (pos_key, _) = position_pda(&mkt, &trader.pubkey());
    let pos =
        Position::try_deserialize(&mut env.svm.get_account(&pos_key).unwrap().data.as_slice())
            .unwrap();

    assert!(env.sell(mkt, &trader, ata, OUTCOME_UP, 500_000, 1).is_err());

    let first_exit = pos.shares_up - 400_000;
    env.sell(mkt, &trader, ata, OUTCOME_UP, first_exit, 1)
        .unwrap();

    env.sell(mkt, &trader, ata, OUTCOME_UP, FULL_EXIT_SENTINEL, 1)
        .unwrap();
    let pos_after =
        Position::try_deserialize(&mut env.svm.get_account(&pos_key).unwrap().data.as_slice())
            .unwrap();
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

    let m0 = env
        .buy(price_mkt, &trader, ata, OUTCOME_UP, 10 * ONE_USDC, 1)
        .unwrap();
    let e0: TradeExecuted = find_anchor_event(&m0).unwrap();
    assert_eq!(e0.fee_amount, 250_000);

    set_clock(&mut env.svm, BASE_TS + 120);
    let m1 = env
        .buy(price_mkt, &trader, ata, OUTCOME_UP, ONE_USDC + 1, 1)
        .unwrap();
    let e1: TradeExecuted = find_anchor_event(&m1).unwrap();
    assert_eq!(e1.fee_amount, 10_001);

    set_clock(&mut env.svm, price_params.cutoff_time - 450);
    let m2 = env
        .buy(price_mkt, &trader, ata, OUTCOME_DOWN, 10 * ONE_USDC, 1)
        .unwrap();
    let e2: TradeExecuted = find_anchor_event(&m2).unwrap();
    assert_eq!(e2.fee_amount, 200_000);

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

    let stale_feed = Pubkey::new_unique();
    write_mock_pyth(
        &mut env.svm,
        stale_feed,
        MockPythSpec {
            owner: PYTH_RECEIVER_PROGRAM_ID,
            discriminator: PYTH_PRICE_UPDATE_V2_DISCRIMINATOR,
            verification_level: 1,
            feed_id: PYTH_BTC_USD_FEED_ID,
            price: 9_500_000_000_000,
            conf: 50_000_000,
            exponent: -8,
            publish_time: BASE_TS - 61,
        },
    );
    let p1 = build_price_1h_params(50 * ONE_USDC, BASE_TS, 41);
    assert!(env.create_market(p1, Some(stale_feed)).is_err());

    let zero_feed = Pubkey::new_unique();
    write_mock_pyth(
        &mut env.svm,
        zero_feed,
        MockPythSpec {
            owner: PYTH_RECEIVER_PROGRAM_ID,
            discriminator: PYTH_PRICE_UPDATE_V2_DISCRIMINATOR,
            verification_level: 1,
            feed_id: PYTH_BTC_USD_FEED_ID,
            price: 0,
            conf: 1,
            exponent: -8,
            publish_time: BASE_TS - 2,
        },
    );
    let p2 = build_price_1h_params(50 * ONE_USDC, BASE_TS, 42);
    assert!(env.create_market(p2, Some(zero_feed)).is_err());

    let wide_conf_feed = Pubkey::new_unique();
    write_mock_pyth(
        &mut env.svm,
        wide_conf_feed,
        MockPythSpec {
            owner: PYTH_RECEIVER_PROGRAM_ID,
            discriminator: PYTH_PRICE_UPDATE_V2_DISCRIMINATOR,
            verification_level: 1,
            feed_id: PYTH_BTC_USD_FEED_ID,
            price: 10_000,
            conf: 101,
            exponent: -8,
            publish_time: BASE_TS - 2,
        },
    );
    let p3 = build_price_1h_params(50 * ONE_USDC, BASE_TS, 43);
    assert!(env.create_market(p3, Some(wide_conf_feed)).is_err());

    let spoof_feed = Pubkey::new_unique();
    write_mock_pyth(
        &mut env.svm,
        spoof_feed,
        MockPythSpec {
            owner: system_program::ID,
            discriminator: PYTH_PRICE_UPDATE_V2_DISCRIMINATOR,
            verification_level: 1,
            feed_id: PYTH_BTC_USD_FEED_ID,
            price: 9_500_000_000_000,
            conf: 50_000_000,
            exponent: -8,
            publish_time: BASE_TS - 2,
        },
    );
    let p4 = build_price_1h_params(50 * ONE_USDC, BASE_TS, 44);
    assert!(env.create_market(p4, Some(spoof_feed)).is_err());

    let partial_feed = Pubkey::new_unique();
    write_mock_pyth(
        &mut env.svm,
        partial_feed,
        MockPythSpec {
            owner: PYTH_RECEIVER_PROGRAM_ID,
            discriminator: PYTH_PRICE_UPDATE_V2_DISCRIMINATOR,
            verification_level: 0,
            feed_id: PYTH_BTC_USD_FEED_ID,
            price: 9_500_000_000_000,
            conf: 50_000_000,
            exponent: -8,
            publish_time: BASE_TS - 2,
        },
    );
    let p5 = build_price_1h_params(50 * ONE_USDC, BASE_TS, 45);
    assert!(env.create_market(p5, Some(partial_feed)).is_err());
}

#[test]
fn test_leaky_bucket_and_unstoppable_sell() {
    let mut env = TestEnv::new(100 * ONE_USDC, 100 * ONE_USDC, 500 * ONE_USDC);

    let p1 = build_trend_params(60 * ONE_USDC, 5_000, BASE_TS, 50);
    let (mkt1, _) = market_pda(&p1.market_id);
    env.create_market(p1, None).unwrap();

    let p2 = build_trend_params(60 * ONE_USDC, 5_000, BASE_TS, 51);
    assert!(env.create_market(p2, None).is_err());

    let (trader, ata) = env.new_trader(100 * ONE_USDC);
    env.buy(mkt1, &trader, ata, OUTCOME_UP, 10 * ONE_USDC, 1)
        .unwrap();

    set_clock(&mut env.svm, BASE_TS + 302_400);
    let p3 = build_trend_params(60 * ONE_USDC, 5_000, BASE_TS + 302_400, 52);
    env.create_market(p3, None).unwrap();

    set_clock(&mut env.svm, BASE_TS + 300);
    let (cfg_key, _) = config_pda();
    let mut cfg_acc = env.svm.get_account(&cfg_key).unwrap();
    let mut cfg_state = Config::try_deserialize(&mut cfg_acc.data.as_slice()).unwrap();
    cfg_state.paused = true;
    cfg_state.paused_at = BASE_TS + 300;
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

// =========================================================================
// PHASE 2 TESTS (FULL SETTLEMENT LIFECYCLE)
// =========================================================================

#[test]
fn test_phase2_full_lifecycle_price_and_redeem() {
    let mut env = TestEnv::new(5_000 * ONE_USDC, 500 * ONE_USDC, 2_000 * ONE_USDC);
    let params = build_price_1h_params(100 * ONE_USDC, BASE_TS, 100);
    let (market, _) = market_pda(&params.market_id);

    env.create_market(params, Some(env.pyth_feed)).unwrap();

    set_clock(&mut env.svm, BASE_TS + 200);
    let (winner, winner_ata) = env.new_trader(500 * ONE_USDC);
    let (loser, loser_ata) = env.new_trader(500 * ONE_USDC);

    env.buy(market, &winner, winner_ata, OUTCOME_UP, 25 * ONE_USDC, 1)
        .unwrap();
    env.buy(market, &loser, loser_ata, OUTCOME_DOWN, 20 * ONE_USDC, 1)
        .unwrap();

    // close_trading before cutoff rejects; at cutoff succeeds
    let (stranger, _) = env.new_trader(10 * ONE_USDC);
    assert!(env.close_trading(&stranger, market).is_err());

    set_clock(&mut env.svm, params.cutoff_time);
    env.close_trading(&stranger, market).unwrap();

    // Keeper posts Pyth checkpoints bracketing end_time (BTC went from $95k to $96k => UP)
    let keeper = Keypair::new_from_array(env.keeper.to_bytes()[..32].try_into().unwrap());
    let pyth = env.pyth_feed;
    set_clock(&mut env.svm, params.end_time - 30);
    env.update_pyth(9_600_000_000_000, 50_000_000, -8, params.end_time - 30);
    let cp1_meta = env.post_checkpoint_as(&keeper, market, pyth).unwrap();
    let cp1_evt: PriceCheckpointPosted = find_anchor_event(&cp1_meta).unwrap();
    assert_eq!(cp1_evt.ring_count, 1);

    set_clock(&mut env.svm, params.end_time + 30);
    env.update_pyth(9_610_000_000_000, 50_000_000, -8, params.end_time + 30);
    env.post_checkpoint_as(&keeper, market, pyth).unwrap();

    // Contradicting DOWN proposal fails OutcomeMismatchWithOracle; UP proposal succeeds
    let resolver = Keypair::new_from_array(env.resolver.to_bytes()[..32].try_into().unwrap());
    let resolver_ata = env.resolver_usdc;
    assert!(env
        .propose_outcome(
            &resolver,
            resolver_ata,
            market,
            OUTCOME_DOWN,
            "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi",
            true,
        )
        .is_err());

    let prop_meta = env
        .propose_outcome(
            &resolver,
            resolver_ata,
            market,
            OUTCOME_UP,
            "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi",
            true,
        )
        .unwrap();
    let prop_evt: OutcomeProposed = find_anchor_event(&prop_meta).unwrap();
    assert_eq!(prop_evt.bond, 10 * ONE_USDC);
    assert_eq!(prop_evt.end_price, 9_600_000_000_000);

    // Finalize before dispute_deadline fails; after deadline succeeds
    assert!(env
        .finalize_and_sweep(&stranger, market, Some(resolver_ata), None)
        .is_err());

    set_clock(&mut env.svm, prop_evt.dispute_deadline + 1);
    let res_before = read_token_amount(&env.svm, &resolver_ata);
    let fin_meta = env
        .finalize_and_sweep(&stranger, market, Some(resolver_ata), None)
        .unwrap();
    let fin_evt: MarketFinalized = find_anchor_event(&fin_meta).unwrap();
    assert_eq!(fin_evt.outcome, OUTCOME_UP);
    let _sweep_evt: MarketSwept = find_anchor_event(&fin_meta).unwrap();
    assert_eq!(
        read_token_amount(&env.svm, &resolver_ata),
        res_before + 10 * ONE_USDC
    );

    // Winner redeems exact shares_up 1:1 USDC; loser redeems 0
    let (w_pos_key, _) = position_pda(&market, &winner.pubkey());
    let w_pos =
        Position::try_deserialize(&mut env.svm.get_account(&w_pos_key).unwrap().data.as_slice())
            .unwrap();
    let w_bal_before = read_token_amount(&env.svm, &winner_ata);
    let l_bal_before = read_token_amount(&env.svm, &loser_ata);

    let r1 = env.redeem(&winner, winner_ata, market).unwrap();
    let r1_evt: PositionRedeemed = find_anchor_event(&r1).unwrap();
    assert_eq!(r1_evt.payout, w_pos.shares_up);
    assert!(!r1_evt.is_void);
    assert_eq!(
        read_token_amount(&env.svm, &winner_ata),
        w_bal_before + w_pos.shares_up
    );

    let r2 = env.redeem(&loser, loser_ata, market).unwrap();
    let r2_evt: PositionRedeemed = find_anchor_event(&r2).unwrap();
    assert_eq!(r2_evt.payout, 0);
    assert_eq!(read_token_amount(&env.svm, &loser_ata), l_bal_before);

    // Position PDA closed (cannot double-redeem) and all market collateral cleanly drained
    assert!(
        env.svm.get_account(&w_pos_key).is_none()
            || env.svm.get_account(&w_pos_key).unwrap().data.is_empty()
    );
    let mkt = Market::try_deserialize(&mut env.svm.get_account(&market).unwrap().data.as_slice())
        .unwrap();
    assert_eq!(mkt.collateral, 0);
    let cfg = env.assert_global_solvency();
    assert_eq!(cfg.total_market_collateral, 0);
    assert_eq!(cfg.bond_balance, 0);
}

#[test]
fn test_phase2_void_path_cost_basis_refund() {
    let mut env = TestEnv::new(5_000 * ONE_USDC, 500 * ONE_USDC, 2_000 * ONE_USDC);
    let params = build_trend_params(100 * ONE_USDC, 6_000, BASE_TS, 101);
    let (market, _) = market_pda(&params.market_id);
    env.create_market(params, None).unwrap();

    let (alice, alice_ata) = env.new_trader(500 * ONE_USDC);
    let (bob, bob_ata) = env.new_trader(500 * ONE_USDC);

    set_clock(&mut env.svm, BASE_TS + 100);
    env.buy(market, &alice, alice_ata, OUTCOME_UP, 20 * ONE_USDC, 1)
        .unwrap();
    env.buy(market, &bob, bob_ata, OUTCOME_DOWN, 15 * ONE_USDC, 1)
        .unwrap();

    set_clock(&mut env.svm, params.end_time);
    let resolver = Keypair::new_from_array(env.resolver.to_bytes()[..32].try_into().unwrap());
    let resolver_ata = env.resolver_usdc;
    let prop_meta = env
        .propose_outcome(
            &resolver,
            resolver_ata,
            market,
            OUTCOME_VOID,
            "QmVoidCid123",
            false,
        )
        .unwrap();
    let prop_evt: OutcomeProposed = find_anchor_event(&prop_meta).unwrap();

    set_clock(&mut env.svm, prop_evt.dispute_deadline + 1);
    let (caller, _) = env.new_trader(ONE_USDC);
    let fin_meta = env
        .finalize_and_sweep(&caller, market, Some(resolver_ata), None)
        .unwrap();
    let void_evt: MarketVoided = find_anchor_event(&fin_meta).unwrap();
    assert_eq!(void_evt.void_total_basis, 35 * ONE_USDC);
    assert_eq!(void_evt.void_pool, 35 * ONE_USDC);

    // Non-VOID redeem must fail; redeem_void refunds exact full cost basis with 0 fee
    assert!(env.redeem(&alice, alice_ata, market).is_err());

    let alice_before = read_token_amount(&env.svm, &alice_ata);
    let bob_before = read_token_amount(&env.svm, &bob_ata);
    env.redeem_void(&alice, alice_ata, market).unwrap();
    env.redeem_void(&bob, bob_ata, market).unwrap();
    assert_eq!(
        read_token_amount(&env.svm, &alice_ata),
        alice_before + 20 * ONE_USDC
    );
    assert_eq!(
        read_token_amount(&env.svm, &bob_ata),
        bob_before + 15 * ONE_USDC
    );

    env.assert_global_solvency();
}

#[test]
fn test_phase2_dispute_win_lose_50_50_split() {
    let mut env = TestEnv::new(5_000 * ONE_USDC, 500 * ONE_USDC, 3_000 * ONE_USDC);
    let resolver = Keypair::new_from_array(env.resolver.to_bytes()[..32].try_into().unwrap());
    let arbiter = Keypair::new_from_array(env.arbiter.to_bytes()[..32].try_into().unwrap());
    let resolver_ata = env.resolver_usdc;
    let (disputer, disputer_ata) = env.new_trader(1_000 * ONE_USDC);
    let (trader, trader_ata) = env.new_trader(500 * ONE_USDC);

    // Direction A: Proposal UPHELD -> proposer gets 15 USDC (10 + 5), Vault gets 5 USDC
    let p_a = build_trend_params(100 * ONE_USDC, 5_000, BASE_TS, 102);
    let (mkt_a, _) = market_pda(&p_a.market_id);
    env.create_market(p_a, None).unwrap();
    set_clock(&mut env.svm, BASE_TS + 100);
    env.buy(mkt_a, &trader, trader_ata, OUTCOME_UP, 10 * ONE_USDC, 1)
        .unwrap();

    set_clock(&mut env.svm, p_a.end_time);
    env.propose_outcome(&resolver, resolver_ata, mkt_a, OUTCOME_UP, "QmPropA", false)
        .unwrap();
    env.dispute(&disputer, disputer_ata, mkt_a, "QmDispA")
        .unwrap();

    let cfg_before = env.assert_global_solvency();
    let res_before = read_token_amount(&env.svm, &resolver_ata);
    let disp_before = read_token_amount(&env.svm, &disputer_ata);

    let arb_meta = env
        .arbitrate(
            &arbiter,
            mkt_a,
            resolver_ata,
            disputer_ata,
            OUTCOME_UP,
            false,
        )
        .unwrap();
    let arb_evt: MarketArbitrated = find_anchor_event(&arb_meta).unwrap();
    assert_eq!(arb_evt.winner_payout, 15 * ONE_USDC);
    assert_eq!(arb_evt.vault_cut, 5 * ONE_USDC);
    assert_eq!(
        read_token_amount(&env.svm, &resolver_ata),
        res_before + 15 * ONE_USDC
    );
    assert_eq!(read_token_amount(&env.svm, &disputer_ata), disp_before);

    let cfg_after_a = env.assert_global_solvency();
    assert_eq!(
        cfg_after_a.vault_balance,
        cfg_before.vault_balance + 5 * ONE_USDC
    );
    assert_eq!(cfg_after_a.bond_balance, 0);

    // Immediate finalize_and_sweep succeeds right after arbitration without waiting
    env.finalize_and_sweep(&trader, mkt_a, None, None).unwrap();
    let mkt_a_state =
        Market::try_deserialize(&mut env.svm.get_account(&mkt_a).unwrap().data.as_slice()).unwrap();
    assert_eq!(mkt_a_state.state, MarketState::Final);
    assert_eq!(mkt_a_state.resolved_outcome, OUTCOME_UP);

    // Direction B: Dispute UPHELD -> disputer gets 15 USDC (10 + 5), Vault gets 5 USDC
    let start_b = p_a.end_time + 1_000;
    set_clock(&mut env.svm, start_b);
    let p_b = build_trend_params(100 * ONE_USDC, 5_000, start_b, 103);
    let (mkt_b, _) = market_pda(&p_b.market_id);
    env.create_market(p_b, None).unwrap();
    set_clock(&mut env.svm, p_b.end_time);
    env.propose_outcome(&resolver, resolver_ata, mkt_b, OUTCOME_UP, "QmPropB", false)
        .unwrap();
    env.dispute(&disputer, disputer_ata, mkt_b, "QmDispB")
        .unwrap();

    let cfg_before_b = env.assert_global_solvency();
    let res_before_b = read_token_amount(&env.svm, &resolver_ata);
    let disp_before_b = read_token_amount(&env.svm, &disputer_ata);

    env.arbitrate(
        &arbiter,
        mkt_b,
        resolver_ata,
        disputer_ata,
        OUTCOME_DOWN,
        false,
    )
    .unwrap();
    assert_eq!(read_token_amount(&env.svm, &resolver_ata), res_before_b);
    assert_eq!(
        read_token_amount(&env.svm, &disputer_ata),
        disp_before_b + 15 * ONE_USDC
    );
    let cfg_after_b = env.assert_global_solvency();
    assert_eq!(
        cfg_after_b.vault_balance,
        cfg_before_b.vault_balance + 5 * ONE_USDC
    );
    env.finalize_and_sweep(&trader, mkt_b, None, None).unwrap();
}

#[test]
fn test_phase2_second_dispute_and_late_dispute_rejected() {
    let mut env = TestEnv::new(5_000 * ONE_USDC, 500 * ONE_USDC, 2_000 * ONE_USDC);
    let resolver = Keypair::new_from_array(env.resolver.to_bytes()[..32].try_into().unwrap());
    let resolver_ata = env.resolver_usdc;
    let (d1, d1_ata) = env.new_trader(500 * ONE_USDC);
    let (d2, d2_ata) = env.new_trader(500 * ONE_USDC);

    let p1 = build_trend_params(100 * ONE_USDC, 5_000, BASE_TS, 104);
    let (m1, _) = market_pda(&p1.market_id);
    env.create_market(p1, None).unwrap();
    set_clock(&mut env.svm, p1.end_time);
    env.propose_outcome(&resolver, resolver_ata, m1, OUTCOME_UP, "QmProp1", false)
        .unwrap();

    // Proposer cannot dispute own proposal
    assert!(env.dispute(&resolver, resolver_ata, m1, "QmSelf").is_err());

    // First dispute succeeds
    let d_meta = env.dispute(&d1, d1_ata, m1, "QmFirstDisp").unwrap();
    let d_evt: OutcomeDisputed = find_anchor_event(&d_meta).unwrap();
    assert_eq!(d_evt.bond, 10 * ONE_USDC);

    // Second dispute strictly rejected (single round only)
    assert!(env.dispute(&d2, d2_ata, m1, "QmSecondDisp").is_err());

    // Non-arbiter cannot arbitrate
    assert!(env
        .arbitrate(&d2, m1, resolver_ata, d1_ata, OUTCOME_UP, false)
        .is_err());

    // Dispute after deadline rejected on fresh market
    let start_2 = p1.end_time + 1_000;
    set_clock(&mut env.svm, start_2);
    let p2 = build_trend_params(100 * ONE_USDC, 5_000, start_2, 105);
    let (m2, _) = market_pda(&p2.market_id);
    env.create_market(p2, None).unwrap();
    set_clock(&mut env.svm, p2.end_time);
    let p2_meta = env
        .propose_outcome(&resolver, resolver_ata, m2, OUTCOME_UP, "QmProp2", false)
        .unwrap();
    let p2_evt: OutcomeProposed = find_anchor_event(&p2_meta).unwrap();

    set_clock(&mut env.svm, p2_evt.dispute_deadline + 1);
    assert!(env.dispute(&d1, d1_ata, m2, "QmTooLate").is_err());
}

#[test]
fn test_phase2_fallback_proposal_and_proposer_reward() {
    let mut env = TestEnv::new(5_000 * ONE_USDC, 500 * ONE_USDC, 2_000 * ONE_USDC);
    let (fallback, fallback_ata) = env.new_trader(1_000 * ONE_USDC);
    let (t1, t1_ata) = env.new_trader(1_000 * ONE_USDC);
    let (t2, t2_ata) = env.new_trader(1_000 * ONE_USDC);

    // Market A: non-zero volume producing fees so 5% * fees > 2 USDC (e.g. 500+400 = 900 USDC volume -> 9 USDC fees -> reward = 2 USDC min floor; let's verify exact max(5%*F, 2))
    let p1 = build_trend_params(400 * ONE_USDC, 5_000, BASE_TS, 106);
    let (m1, _) = market_pda(&p1.market_id);
    env.create_market(p1, None).unwrap();
    set_clock(&mut env.svm, BASE_TS + 100);
    // Buy 500 USDC t1 (fee 5 USDC) + 500 USDC t2 (fee 5 USDC) => 10 USDC fees -> max(5%*10=0.5, 2) = 2 USDC reward
    env.buy(m1, &t1, t1_ata, OUTCOME_UP, 500 * ONE_USDC, 1)
        .unwrap();
    env.buy(m1, &t2, t2_ata, OUTCOME_DOWN, 500 * ONE_USDC, 1)
        .unwrap();

    // Stranger cannot propose before end_time + 12h
    set_clock(&mut env.svm, p1.end_time + FALLBACK_PROPOSE_DELAY - 1);
    assert!(env
        .propose_outcome(&fallback, fallback_ata, m1, OUTCOME_UP, "QmEarly", false)
        .is_err());

    // At end_time + 12h, fallback proposer succeeds
    set_clock(&mut env.svm, p1.end_time + FALLBACK_PROPOSE_DELAY);
    let prop_meta = env
        .propose_outcome(
            &fallback,
            fallback_ata,
            m1,
            OUTCOME_UP,
            "QmFallbackA",
            false,
        )
        .unwrap();
    let prop_evt: OutcomeProposed = find_anchor_event(&prop_meta).unwrap();
    assert!(prop_evt.is_fallback);

    set_clock(&mut env.svm, prop_evt.dispute_deadline + 1);
    let fb_before = read_token_amount(&env.svm, &fallback_ata);
    let fin_meta = env
        .finalize_and_sweep(&fallback, m1, Some(fallback_ata), None)
        .unwrap();
    let sweep_evt: MarketSwept = find_anchor_event(&fin_meta).unwrap();
    assert_eq!(sweep_evt.proposer_reward, 2 * ONE_USDC);
    assert_eq!(sweep_evt.net_fees, 8 * ONE_USDC);
    assert_eq!(
        read_token_amount(&env.svm, &fallback_ata),
        fb_before + prop_evt.bond + 2 * ONE_USDC
    );

    // Zero-volume market: finalize_and_sweep must NEVER revert and pays 0 reward cleanly
    let start_z = p1.end_time + FALLBACK_PROPOSE_DELAY + 100_000;
    set_clock(&mut env.svm, start_z);
    let p2 = build_trend_params(50 * ONE_USDC, 5_000, start_z, 107);
    let (m2, _) = market_pda(&p2.market_id);
    env.create_market(p2, None).unwrap();
    set_clock(&mut env.svm, p2.end_time + FALLBACK_PROPOSE_DELAY);
    let prop2 = env
        .propose_outcome(
            &fallback,
            fallback_ata,
            m2,
            OUTCOME_DOWN,
            "QmFallbackZero",
            false,
        )
        .unwrap();
    let prop2_evt: OutcomeProposed = find_anchor_event(&prop2).unwrap();
    set_clock(&mut env.svm, prop2_evt.dispute_deadline + 1);
    let fb2_before = read_token_amount(&env.svm, &fallback_ata);
    let fin2 = env
        .finalize_and_sweep(&fallback, m2, Some(fallback_ata), None)
        .unwrap();
    let sweep2: MarketSwept = find_anchor_event(&fin2).unwrap();
    assert_eq!(sweep2.proposer_reward, 0);
    assert_eq!(
        read_token_amount(&env.svm, &fallback_ata),
        fb2_before + prop2_evt.bond
    );

    env.assert_global_solvency();
}

#[test]
fn test_phase2_arbiter_dead_man_switch_7_days() {
    let mut env = TestEnv::new(5_000 * ONE_USDC, 500 * ONE_USDC, 2_000 * ONE_USDC);
    let resolver = Keypair::new_from_array(env.resolver.to_bytes()[..32].try_into().unwrap());
    let resolver_ata = env.resolver_usdc;
    let (disputer, disputer_ata) = env.new_trader(500 * ONE_USDC);
    let (trader, trader_ata) = env.new_trader(500 * ONE_USDC);

    let p = build_trend_params(100 * ONE_USDC, 5_000, BASE_TS, 108);
    let (mkt, _) = market_pda(&p.market_id);
    env.create_market(p, None).unwrap();
    set_clock(&mut env.svm, BASE_TS + 100);
    env.buy(mkt, &trader, trader_ata, OUTCOME_UP, 30 * ONE_USDC, 1)
        .unwrap();

    set_clock(&mut env.svm, p.end_time);
    env.propose_outcome(&resolver, resolver_ata, mkt, OUTCOME_UP, "QmProp", false)
        .unwrap();
    let disp_time = p.end_time + 100;
    set_clock(&mut env.svm, disp_time);
    env.dispute(&disputer, disputer_ata, mkt, "QmDisp").unwrap();

    // Before 7 days, permissionless finalize fails TimeoutNotReached
    set_clock(&mut env.svm, disp_time + ARBITER_TIMEOUT - 1);
    assert!(env
        .finalize_and_sweep(&trader, mkt, Some(resolver_ata), Some(disputer_ata))
        .is_err());

    // At 7 days, anyone settles to VOID and BOTH bonds are refunded with zero slash
    set_clock(&mut env.svm, disp_time + ARBITER_TIMEOUT);
    let res_before = read_token_amount(&env.svm, &resolver_ata);
    let disp_before = read_token_amount(&env.svm, &disputer_ata);
    let fin = env
        .finalize_and_sweep(&trader, mkt, Some(resolver_ata), Some(disputer_ata))
        .unwrap();
    let _void_evt: MarketVoided = find_anchor_event(&fin).unwrap();

    assert_eq!(
        read_token_amount(&env.svm, &resolver_ata),
        res_before + 10 * ONE_USDC
    );
    assert_eq!(
        read_token_amount(&env.svm, &disputer_ata),
        disp_before + 10 * ONE_USDC
    );

    let t_before = read_token_amount(&env.svm, &trader_ata);
    env.redeem_void(&trader, trader_ata, mkt).unwrap();
    assert_eq!(
        read_token_amount(&env.svm, &trader_ata),
        t_before + 30 * ONE_USDC
    );
    env.assert_global_solvency();
}

#[test]
fn test_phase2_pause_unpause_and_72h_auto_expiry() {
    let mut env = TestEnv::new(5_000 * ONE_USDC, 500 * ONE_USDC, 2_000 * ONE_USDC);
    let authority = Keypair::new_from_array(env.authority.to_bytes()[..32].try_into().unwrap());
    let resolver = Keypair::new_from_array(env.resolver.to_bytes()[..32].try_into().unwrap());
    let resolver_ata = env.resolver_usdc;
    let (trader, trader_ata) = env.new_trader(1_000 * ONE_USDC);

    let p_global = build_trend_params(100 * ONE_USDC, 5_000, BASE_TS, 109);
    let (m_global, _) = market_pda(&p_global.market_id);
    env.create_market(p_global, None).unwrap();

    set_clock(&mut env.svm, BASE_TS + 200);
    env.buy(m_global, &trader, trader_ata, OUTCOME_UP, 20 * ONE_USDC, 1)
        .unwrap();

    // Non-authority cannot pause; authority global pause blocks buys while sells still succeed
    assert!(env.pause(&trader, None).is_err());
    env.pause(&authority, None).unwrap();
    assert!(env
        .buy(m_global, &trader, trader_ata, OUTCOME_UP, 5 * ONE_USDC, 1)
        .is_err());
    env.sell(m_global, &trader, trader_ata, OUTCOME_UP, 5 * ONE_USDC, 1)
        .unwrap();

    // Explicit global unpause restores buys
    env.unpause(&authority, None).unwrap();
    env.buy(m_global, &trader, trader_ata, OUTCOME_UP, 5 * ONE_USDC, 1)
        .unwrap();

    // Global pause auto-expires cleanly after 72h without an unpause transaction
    let start_long = BASE_TS + 300;
    set_clock(&mut env.svm, start_long);
    let mut p_long = build_trend_params(100 * ONE_USDC, 5_000, start_long, 110);
    p_long.cutoff_time = start_long + PAUSE_EXPIRY + 10_000;
    p_long.end_time = start_long + PAUSE_EXPIRY + 20_000;
    p_long.market_id = compute_market_id(&p_long);
    let (m_long, _) = market_pda(&p_long.market_id);
    env.create_market(p_long, None).unwrap();

    // Per-market pause on m_global is one-way, sells work, rapid VOID proposal works
    let pause_mkt_ts = BASE_TS + 400;
    set_clock(&mut env.svm, pause_mkt_ts);
    env.pause(&authority, Some(m_global)).unwrap();
    assert!(env.unpause(&authority, Some(m_global)).is_err());
    assert!(env
        .buy(m_global, &trader, trader_ata, OUTCOME_UP, 5 * ONE_USDC, 1)
        .is_err());
    env.sell(m_global, &trader, trader_ata, OUTCOME_UP, 2 * ONE_USDC, 1)
        .unwrap();

    let void_prop = env
        .propose_outcome(
            &resolver,
            resolver_ata,
            m_global,
            OUTCOME_VOID,
            "QmPauseVoid",
            false,
        )
        .unwrap();
    let void_prop_evt: OutcomeProposed = find_anchor_event(&void_prop).unwrap();
    assert_eq!(
        void_prop_evt.dispute_deadline,
        pause_mkt_ts + RAPID_VOID_WINDOW
    );

    // Global pause auto-expiry test on m_long
    let pause_ts = BASE_TS + 500;
    set_clock(&mut env.svm, pause_ts);
    env.pause(&authority, None).unwrap();
    assert!(env
        .buy(m_long, &trader, trader_ata, OUTCOME_UP, 5 * ONE_USDC, 1)
        .is_err());
    set_clock(&mut env.svm, pause_ts + PAUSE_EXPIRY);
    env.buy(m_long, &trader, trader_ata, OUTCOME_UP, 5 * ONE_USDC, 1)
        .unwrap();

    // Per-market 72h auto-expiry without proposal -> permissionless finalize_and_sweep to Void + redeem_void
    let t_mkt2 = pause_ts + PAUSE_EXPIRY + 100;
    set_clock(&mut env.svm, t_mkt2);
    let p_mkt2 = build_trend_params(100 * ONE_USDC, 5_000, t_mkt2, 111);
    let (mkt2, _) = market_pda(&p_mkt2.market_id);
    env.create_market(p_mkt2, None).unwrap();
    set_clock(&mut env.svm, t_mkt2 + 100);
    env.buy(mkt2, &trader, trader_ata, OUTCOME_DOWN, 12 * ONE_USDC, 1)
        .unwrap();
    env.pause(&authority, Some(mkt2)).unwrap();

    // Before 72h pause expiry -> finalize_and_sweep fails
    set_clock(&mut env.svm, t_mkt2 + 100 + PAUSE_EXPIRY - 1);
    assert!(env.finalize_and_sweep(&trader, mkt2, None, None).is_err());

    // At 72h pause expiry -> permissionless Void settle + redeem_void refund
    set_clock(&mut env.svm, t_mkt2 + 100 + PAUSE_EXPIRY);
    env.finalize_and_sweep(&trader, mkt2, None, None).unwrap();
    let bal_before = read_token_amount(&env.svm, &trader_ata);
    env.redeem_void(&trader, trader_ata, mkt2).unwrap();
    assert_eq!(
        read_token_amount(&env.svm, &trader_ata),
        bal_before + 12 * ONE_USDC
    );
    env.assert_global_solvency();
}

#[test]
fn test_phase2_stale_pyth_checkpoint_at_resolution_reverts() {
    let mut env = TestEnv::new(5_000 * ONE_USDC, 500 * ONE_USDC, 2_000 * ONE_USDC);
    let keeper = Keypair::new_from_array(env.keeper.to_bytes()[..32].try_into().unwrap());
    let resolver = Keypair::new_from_array(env.resolver.to_bytes()[..32].try_into().unwrap());
    let resolver_ata = env.resolver_usdc;
    let pyth = env.pyth_feed;

    let params = build_price_1h_params(100 * ONE_USDC, BASE_TS, 112);
    let (market, _) = market_pda(&params.market_id);
    env.create_market(params, Some(pyth)).unwrap();

    // Unauthorized keeper rejected
    assert!(env.post_checkpoint_as(&resolver, market, pyth).is_err());

    // Qualifying checkpoint is at end_time - 241s (> 2 * 120s heartbeat), followed by end_time + 10s
    let stale_cp_ts = params.end_time - 241;
    set_clock(&mut env.svm, stale_cp_ts);
    env.update_pyth(9_600_000_000_000, 50_000_000, -8, stale_cp_ts);
    env.post_checkpoint_as(&keeper, market, pyth).unwrap();

    let post_ts = params.end_time + 10;
    set_clock(&mut env.svm, post_ts);
    env.update_pyth(9_610_000_000_000, 50_000_000, -8, post_ts);
    env.post_checkpoint_as(&keeper, market, pyth).unwrap();

    // Proposal must revert PythPriceStale because qualifying checkpoint age (241s) > 2*heartbeat (240s)
    assert!(env
        .propose_outcome(
            &resolver,
            resolver_ata,
            market,
            OUTCOME_UP,
            "QmStaleCp",
            true
        )
        .is_err());

    // Now post a valid checkpoint within <= 240s of end_time AND confirm it can still fail if no > end_time follows;
    // here we test fresh ring where checkpoints bracket within heartbeat -> succeeds
    let mut env2 = TestEnv::new(5_000 * ONE_USDC, 500 * ONE_USDC, 2_000 * ONE_USDC);
    let keeper2 = Keypair::new_from_array(env2.keeper.to_bytes()[..32].try_into().unwrap());
    let resolver2 = Keypair::new_from_array(env2.resolver.to_bytes()[..32].try_into().unwrap());
    let pyth2 = env2.pyth_feed;
    let params2 = build_price_1h_params(100 * ONE_USDC, BASE_TS, 113);
    let (mkt2, _) = market_pda(&params2.market_id);
    env2.create_market(params2, Some(pyth2)).unwrap();

    // Verify ring account count increases and freshly bracketing checkpoints resolve cleanly
    set_clock(&mut env2.svm, params2.end_time - 120);
    env2.update_pyth(9_400_000_000_000, 50_000_000, -8, params2.end_time - 120);
    env2.post_checkpoint_as(&keeper2, mkt2, pyth2).unwrap();

    set_clock(&mut env2.svm, params2.end_time + 5);
    env2.update_pyth(9_450_000_000_000, 50_000_000, -8, params2.end_time + 5);
    env2.post_checkpoint_as(&keeper2, mkt2, pyth2).unwrap();

    let (ring_key, _) = price_ring_pda(&mkt2);
    let ring =
        PriceRing::try_deserialize(&mut env2.svm.get_account(&ring_key).unwrap().data.as_slice())
            .unwrap();
    assert_eq!(ring.count, 2);

    env2.propose_outcome(
        &resolver2,
        env2.resolver_usdc,
        mkt2,
        OUTCOME_DOWN,
        "QmFreshBracket",
        true,
    )
    .unwrap();
}

#[test]
fn test_phase2_per_market_price_ring_isolation_and_12h_fallback() {
    let mut env = TestEnv::new(5_000 * ONE_USDC, 500 * ONE_USDC, 3_000 * ONE_USDC);
    let keeper = Keypair::new_from_array(env.keeper.to_bytes()[..32].try_into().unwrap());
    let pyth = env.pyth_feed;

    // Create two overlapping BTC/USD markets on the same feed (A and B)
    let p_a = build_price_1h_params(100 * ONE_USDC, BASE_TS, 201);
    let p_b = build_price_1h_params(100 * ONE_USDC, BASE_TS, 202);
    let (mkt_a, _) = market_pda(&p_a.market_id);
    let (mkt_b, _) = market_pda(&p_b.market_id);
    env.create_market(p_a, Some(pyth)).unwrap();
    env.create_market(p_b, Some(pyth)).unwrap();

    // Trade both markets A and B
    let (winner_a, winner_a_ata) = env.new_trader(500 * ONE_USDC);
    let (loser_a, loser_a_ata) = env.new_trader(500 * ONE_USDC);
    let (trader_b, trader_b_ata) = env.new_trader(500 * ONE_USDC);
    let (fallback, fallback_ata) = env.new_trader(500 * ONE_USDC);

    set_clock(&mut env.svm, BASE_TS + 200);
    env.buy(mkt_a, &winner_a, winner_a_ata, OUTCOME_UP, 30 * ONE_USDC, 1)
        .unwrap();
    env.buy(mkt_a, &loser_a, loser_a_ata, OUTCOME_DOWN, 20 * ONE_USDC, 1)
        .unwrap();
    env.buy(mkt_b, &trader_b, trader_b_ata, OUTCOME_UP, 25 * ONE_USDC, 1)
        .unwrap();

    // Close trading on A and B at cutoff_time, then post bracketing checkpoints to A while A is Closed
    set_clock(&mut env.svm, p_a.cutoff_time);
    env.close_trading(&fallback, mkt_a).unwrap();
    env.close_trading(&fallback, mkt_b).unwrap();

    let a_pre_ts = p_a.end_time - 60;
    set_clock(&mut env.svm, a_pre_ts);
    env.update_pyth(9_650_000_000_000, 50_000_000, -8, a_pre_ts);
    env.post_checkpoint_as(&keeper, mkt_a, pyth).unwrap();

    let a_post_ts = p_a.end_time + 30;
    set_clock(&mut env.svm, a_post_ts);
    env.update_pyth(9_660_000_000_000, 50_000_000, -8, a_post_ts);
    env.post_checkpoint_as(&keeper, mkt_a, pyth).unwrap();

    // Post >64 checkpoints to Market B spanning >12 hours (70 * 650s = 45,500s > 43,200s)
    // with a contradicting price ($90k DOWN) to prove zero cross-market interference or eviction.
    for i in 1..=70i64 {
        let ts = a_post_ts + i * 650;
        set_clock(&mut env.svm, ts);
        env.update_pyth(9_000_000_000_000, 50_000_000, -8, ts);
        env.post_checkpoint_as(&keeper, mkt_b, pyth).unwrap();
    }

    let (ring_a_key, _) = price_ring_pda(&mkt_a);
    let (ring_b_key, _) = price_ring_pda(&mkt_b);
    let ring_a =
        PriceRing::try_deserialize(&mut env.svm.get_account(&ring_a_key).unwrap().data.as_slice())
            .unwrap();
    let ring_b =
        PriceRing::try_deserialize(&mut env.svm.get_account(&ring_b_key).unwrap().data.as_slice())
            .unwrap();
    assert_eq!(ring_a.count, 2);
    assert_eq!(ring_a.market, mkt_a);
    assert_eq!(ring_b.count, 64);
    assert_eq!(ring_b.market, mkt_b);

    // Passing Market B's ring when proposing Market A must be rejected
    let (config_key, _) = config_pda();
    let (vault_key, _) = vault_pda();
    let bad_ring_ix = Instruction::new_with_bytes(
        agentic_market::id(),
        &agentic_market::instruction::ProposeOutcome {
            outcome: OUTCOME_UP,
            evidence_hash: "QmWrongRing".to_string(),
        }
        .data(),
        agentic_market::accounts::ProposeOutcome {
            proposer: fallback.pubkey(),
            config: config_key,
            market: mkt_a,
            usdc_mint: env.usdc_mint,
            proposer_usdc: fallback_ata,
            vault_token_account: vault_key,
            price_ring: Some(ring_b_key),
            token_program: token_program_id(),
        }
        .to_account_metas(None),
    );
    assert!(send_ix(&mut env.svm, bad_ring_ix, &fallback, &[&fallback]).is_err());

    // Now past A's 12h fallback delay (45,530s > 43,200s): fallback proposer proposes A's real UP outcome
    let prop_meta = env
        .propose_outcome(
            &fallback,
            fallback_ata,
            mkt_a,
            OUTCOME_UP,
            "QmFallbackPriceA",
            true,
        )
        .unwrap();
    let prop_evt: OutcomeProposed = find_anchor_event(&prop_meta).unwrap();
    assert!(prop_evt.is_fallback);
    assert_eq!(prop_evt.outcome, OUTCOME_UP);
    assert_eq!(prop_evt.end_price, 9_650_000_000_000);

    // Posting to Market A once Proposed must be rejected
    let late_cp_ts = a_post_ts + 71 * 650;
    set_clock(&mut env.svm, late_cp_ts);
    env.update_pyth(9_700_000_000_000, 50_000_000, -8, late_cp_ts);
    assert!(env.post_checkpoint_as(&keeper, mkt_a, pyth).is_err());

    // Finalize A after dispute window and redeem winners 1:1 USDC
    set_clock(&mut env.svm, prop_evt.dispute_deadline + 1);
    let fb_before = read_token_amount(&env.svm, &fallback_ata);
    let fin_meta = env
        .finalize_and_sweep(&fallback, mkt_a, Some(fallback_ata), None)
        .unwrap();
    let fin_evt: MarketFinalized = find_anchor_event(&fin_meta).unwrap();
    assert_eq!(fin_evt.outcome, OUTCOME_UP);
    let sweep_evt: MarketSwept = find_anchor_event(&fin_meta).unwrap();
    assert_eq!(
        read_token_amount(&env.svm, &fallback_ata),
        fb_before + prop_evt.bond + sweep_evt.proposer_reward
    );

    let (w_pos_key, _) = position_pda(&mkt_a, &winner_a.pubkey());
    let w_pos =
        Position::try_deserialize(&mut env.svm.get_account(&w_pos_key).unwrap().data.as_slice())
            .unwrap();
    let w_before = read_token_amount(&env.svm, &winner_a_ata);
    let l_before = read_token_amount(&env.svm, &loser_a_ata);

    let r1 = env.redeem(&winner_a, winner_a_ata, mkt_a).unwrap();
    let r1_evt: PositionRedeemed = find_anchor_event(&r1).unwrap();
    assert_eq!(r1_evt.payout, w_pos.shares_up);
    assert_eq!(
        read_token_amount(&env.svm, &winner_a_ata),
        w_before + w_pos.shares_up
    );

    let r2 = env.redeem(&loser_a, loser_a_ata, mkt_a).unwrap();
    let r2_evt: PositionRedeemed = find_anchor_event(&r2).unwrap();
    assert_eq!(r2_evt.payout, 0);
    assert_eq!(read_token_amount(&env.svm, &loser_a_ata), l_before);

    env.assert_global_solvency();
}

#[test]
fn test_oracle_sniper_guard_litesvm() {
    let mut env = TestEnv::new(2_000 * ONE_USDC, 500 * ONE_USDC, 1_000 * ONE_USDC);
    let pyth = env.pyth_feed;
    // Start price = $95,000.00 (9_500_000_000_000 @ -8)
    let params = build_price_1h_params(100 * ONE_USDC, BASE_TS, 240);
    let (mkt, _) = market_pda(&params.market_id);
    env.create_market(params, Some(pyth)).unwrap();

    let (trader, ata) = env.new_trader(500 * ONE_USDC);
    let (counter, counter_ata) = env.new_trader(500 * ONE_USDC);

    // 1. Price market buy without pyth_price_update must fail (MissingPythFeed)
    set_clock(&mut env.svm, BASE_TS + 300);
    assert!(env
        .buy_with_pyth(mkt, &trader, ata, OUTCOME_UP, 10 * ONE_USDC, 1, None)
        .is_err());

    // 2. Moderate ITM move (+0.55% -> $95,522.50 at t = start + 1800s) triggers toxicity fee > 1% base fee
    let mid_ts = BASE_TS + 1_800;
    set_clock(&mut env.svm, mid_ts);
    env.update_pyth(9_552_250_000_000, 50_000_000, -8, mid_ts - 2);
    let surge_meta = env
        .buy_with_pyth(mkt, &trader, ata, OUTCOME_UP, 10 * ONE_USDC, 1, Some(pyth))
        .unwrap();
    let surge_evt: TradeExecuted = find_anchor_event(&surge_meta).unwrap();
    // Base 1% fee on 10 USDC would be 100,000; toxicity surge must charge significantly more
    assert!(
        surge_evt.fee_amount > 500_000,
        "expected surged fee > 0.50 USDC, got {}",
        surge_evt.fee_amount
    );

    // 3. Deep ITM move (+1.5% -> $96,425.00 late in window while UP spot < 0.65) reverts with OraclePriceDivergence
    let late_ts = BASE_TS + 2_300;
    set_clock(&mut env.svm, late_ts);
    env.update_pyth(9_642_500_000_000, 50_000_000, -8, late_ts - 2);
    assert!(env
        .buy_with_pyth(mkt, &trader, ata, OUTCOME_UP, 10 * ONE_USDC, 1, Some(pyth))
        .is_err());

    // 4. Counter-side OTM buy (DOWN) and existing UP holder sell remain completely open
    env.buy_with_pyth(
        mkt,
        &counter,
        counter_ata,
        OUTCOME_DOWN,
        5 * ONE_USDC,
        1,
        Some(pyth),
    )
    .unwrap();
    env.sell(mkt, &trader, ata, OUTCOME_UP, 2 * ONE_USDC, 1)
        .unwrap();

    env.assert_global_solvency();
}

#[test]
fn test_early_open_price_markets_tradable_at_cutoff() {
    let mut env = TestEnv::new(2_000 * ONE_USDC, 500 * ONE_USDC, 1_000 * ONE_USDC);
    let pyth = env.pyth_feed;
    let (trader, ata) = env.new_trader(500 * ONE_USDC);

    // 1. Price1h opened 20m early (at :40 for the slot ending at next canonical +1h)
    let end_1h = BASE_TS + 2 * PERIOD_1H;
    let start_1h_early = end_1h - PERIOD_1H - 1_200; // canonical_start - 20m
    let cutoff_1h = end_1h - 1_200;
    set_clock(&mut env.svm, start_1h_early);
    env.update_pyth(9_500_000_000_000, 50_000_000, -8, start_1h_early - 2);

    let mut p1h = CreateMarketParams {
        market_id: [0u8; 32],
        kind: MarketKind::Price1h,
        start_time: start_1h_early,
        cutoff_time: cutoff_1h,
        end_time: end_1h,
        dispute_window: 0,
        source_timeout: 0,
        twap_window: 1_800,
        seed: 30 * ONE_USDC,
        initial_prob_up_bps: BALANCED_PROB_BPS,
        rules_hash: [241; 32],
    };
    p1h.market_id = compute_market_id(&p1h);
    let (mkt_1h, _) = market_pda(&p1h.market_id);
    env.create_market(p1h, Some(pyth)).unwrap();

    // Immediately tradable at :40 (no wait until :00)
    env.buy_with_pyth(
        mkt_1h,
        &trader,
        ata,
        OUTCOME_UP,
        5 * ONE_USDC,
        1,
        Some(pyth),
    )
    .unwrap();

    // 2. Price4h opened 60m early (at +3h for the 4h slot ending at next boundary +4h)
    let base_4h = ((BASE_TS / PERIOD_4H) + 1) * PERIOD_4H;
    let end_4h = base_4h + 2 * PERIOD_4H;
    let start_4h_early = end_4h - PERIOD_4H - 3_600;
    let cutoff_4h = end_4h - 3_600;
    set_clock(&mut env.svm, start_4h_early);
    env.update_pyth(9_510_000_000_000, 50_000_000, -8, start_4h_early - 2);

    let mut p4h = CreateMarketParams {
        market_id: [0u8; 32],
        kind: MarketKind::Price4h,
        start_time: start_4h_early,
        cutoff_time: cutoff_4h,
        end_time: end_4h,
        dispute_window: 0,
        source_timeout: 0,
        twap_window: 3_600,
        seed: 30 * ONE_USDC,
        initial_prob_up_bps: BALANCED_PROB_BPS,
        rules_hash: [242; 32],
    };
    p4h.market_id = compute_market_id(&p4h);
    let (mkt_4h, _) = market_pda(&p4h.market_id);
    env.create_market(p4h, Some(pyth)).unwrap();

    env.buy_with_pyth(
        mkt_4h,
        &trader,
        ata,
        OUTCOME_DOWN,
        5 * ONE_USDC,
        1,
        Some(pyth),
    )
    .unwrap();

    // 3. Creating Price1h 20m+1s early must be rejected with InvalidTimestamps
    let too_early = end_1h - PERIOD_1H - 1_201;
    set_clock(&mut env.svm, too_early);
    env.update_pyth(9_500_000_000_000, 50_000_000, -8, too_early - 2);
    let mut p_bad = CreateMarketParams {
        market_id: [0u8; 32],
        kind: MarketKind::Price1h,
        start_time: too_early,
        cutoff_time: cutoff_1h,
        end_time: end_1h,
        dispute_window: 0,
        source_timeout: 0,
        twap_window: 1_800,
        seed: 30 * ONE_USDC,
        initial_prob_up_bps: BALANCED_PROB_BPS,
        rules_hash: [243; 32],
    };
    p_bad.market_id = compute_market_id(&p_bad);
    assert!(env.create_market(p_bad, Some(pyth)).is_err());

    env.assert_global_solvency();
}

#[test]
fn test_p6_update_roles_and_dedicated_guardian_isolation() {
    let mut env = TestEnv::new(2_000 * ONE_USDC, 500 * ONE_USDC, 1_000 * ONE_USDC);
    let authority = Keypair::new_from_array(env.authority.to_bytes()[..32].try_into().unwrap());
    let new_keeper = Keypair::new();
    let new_resolver = Keypair::new();
    let new_arbiter = Keypair::new();
    let new_guardian = Keypair::new();
    env.svm
        .airdrop(&new_keeper.pubkey(), 1_000_000_000)
        .unwrap();
    env.svm
        .airdrop(&new_resolver.pubkey(), 1_000_000_000)
        .unwrap();
    env.svm
        .airdrop(&new_arbiter.pubkey(), 1_000_000_000)
        .unwrap();
    env.svm
        .airdrop(&new_guardian.pubkey(), 1_000_000_000)
        .unwrap();

    // 1. Default guardian initialized to authority; random key cannot pause
    assert!(env.pause(&new_guardian, None).is_err());

    // 2. Empty update or Pubkey::default() rejected
    assert!(env
        .update_roles(&authority, UpdateRolesParams::default())
        .is_err());
    assert!(env
        .update_roles(
            &authority,
            UpdateRolesParams {
                guardian: Some(Pubkey::default()),
                ..Default::default()
            }
        )
        .is_err());

    // 3. Non-authority cannot rotate roles
    assert!(env
        .update_roles(
            &new_keeper,
            UpdateRolesParams {
                keeper: Some(new_keeper.pubkey()),
                ..Default::default()
            }
        )
        .is_err());

    // 4. Authority rotates all 4 operational roles to distinct pubkeys
    let meta = env
        .update_roles(
            &authority,
            UpdateRolesParams {
                keeper: Some(new_keeper.pubkey()),
                resolver: Some(new_resolver.pubkey()),
                arbiter: Some(new_arbiter.pubkey()),
                guardian: Some(new_guardian.pubkey()),
            },
        )
        .unwrap();
    let evt: RolesUpdatedEvent = find_anchor_event(&meta).unwrap();
    assert_eq!(evt.authority, authority.pubkey());
    assert_eq!(evt.keeper, new_keeper.pubkey());
    assert_eq!(evt.resolver, new_resolver.pubkey());
    assert_eq!(evt.arbiter, new_arbiter.pubkey());
    assert_eq!(evt.guardian, new_guardian.pubkey());

    let (cfg_pda, _) = config_pda();
    let cfg = Config::try_deserialize(&mut env.svm.get_account(&cfg_pda).unwrap().data.as_slice())
        .unwrap();
    assert_eq!(cfg.guardian, new_guardian.pubkey());
    assert_eq!(cfg.keeper, new_keeper.pubkey());

    // 5. Dedicated guardian can call global pause(None), CANNOT call unpause(None) or update_roles
    env.pause(&new_guardian, None).unwrap();
    let cfg_paused =
        Config::try_deserialize(&mut env.svm.get_account(&cfg_pda).unwrap().data.as_slice())
            .unwrap();
    assert!(cfg_paused.paused);
    assert!(env.unpause(&new_guardian, None).is_err());
    assert!(env
        .update_roles(
            &new_guardian,
            UpdateRolesParams {
                keeper: Some(new_guardian.pubkey()),
                ..Default::default()
            }
        )
        .is_err());

    // Authority clears global pause
    env.unpause(&authority, None).unwrap();

    // 6. Dedicated guardian can also pause an individual market, while authority remains intact
    let params = build_price_1h_params(100 * ONE_USDC, BASE_TS, 245);
    let (mkt, _) = market_pda(&params.market_id);
    let pyth = env.pyth_feed;
    env.create_market(params, Some(pyth)).unwrap();
    env.pause(&new_guardian, Some(mkt)).unwrap();
    let mkt_acc =
        Market::try_deserialize(&mut env.svm.get_account(&mkt).unwrap().data.as_slice()).unwrap();
    assert_eq!(mkt_acc.state, MarketState::Paused);
}

#[test]
fn test_p6_rotated_roles_enforce_new_signers() {
    let mut env = TestEnv::new(2_000 * ONE_USDC, 500 * ONE_USDC, 1_000 * ONE_USDC);
    let authority = Keypair::new_from_array(env.authority.to_bytes()[..32].try_into().unwrap());
    let old_keeper = Keypair::new_from_array(env.keeper.to_bytes()[..32].try_into().unwrap());
    let new_keeper = Keypair::new();
    env.svm
        .airdrop(&new_keeper.pubkey(), 1_000_000_000)
        .unwrap();

    let pyth = env.pyth_feed;
    let params = build_price_1h_params(100 * ONE_USDC, BASE_TS, 246);
    let (mkt, _) = market_pda(&params.market_id);
    env.create_market(params, Some(pyth)).unwrap();

    env.update_roles(
        &authority,
        UpdateRolesParams {
            keeper: Some(new_keeper.pubkey()),
            ..Default::default()
        },
    )
    .unwrap();

    // Old keeper now fails; new keeper succeeds
    set_clock(&mut env.svm, BASE_TS + 120);
    env.update_pyth(9_510_000_000_000, 50_000_000, -8, BASE_TS + 118);
    assert!(env.post_checkpoint_as(&old_keeper, mkt, pyth).is_err());
    env.post_checkpoint_as(&new_keeper, mkt, pyth).unwrap();
}

#[test]
fn test_sol_and_btc_concurrent_price_markets_and_feed_isolation() {
    let mut env = TestEnv::new(5_000 * ONE_USDC, 500 * ONE_USDC, 2_000 * ONE_USDC);
    let btc_pyth = env.pyth_feed;
    let sol_pyth = Pubkey::new_unique();

    let sol_spec = MockPythSpec {
        owner: PYTH_RECEIVER_PROGRAM_ID,
        discriminator: PYTH_PRICE_UPDATE_V2_DISCRIMINATOR,
        verification_level: 1,
        feed_id: PYTH_SOL_USD_FEED_ID,
        price: 5_900_000_000, // $59.00 at expo = -8
        conf: 2_500_000,
        exponent: -8,
        publish_time: BASE_TS - 2,
    };
    write_mock_pyth(&mut env.svm, sol_pyth, sol_spec);

    // Concurrent BTC 1h and SOL 1h markets sharing exact same start_time/end_time + SOL 4h
    let btc_params = build_price_1h_params(100 * ONE_USDC, BASE_TS, 11);
    let sol_1h_params = build_price_1h_params(100 * ONE_USDC, BASE_TS, 12);
    let end_4h = ((BASE_TS / PERIOD_4H) + 1) * PERIOD_4H;
    let start_4h = end_4h - PERIOD_4H;
    let mut sol_4h_params = CreateMarketParams {
        market_id: [0u8; 32],
        kind: MarketKind::Price4h,
        start_time: start_4h,
        cutoff_time: end_4h - 3600,
        end_time: end_4h,
        dispute_window: 0,
        source_timeout: 0,
        twap_window: 3_600,
        seed: 100 * ONE_USDC,
        initial_prob_up_bps: BALANCED_PROB_BPS,
        rules_hash: [13u8; 32],
    };
    sol_4h_params.market_id = compute_market_id(&sol_4h_params);

    let (btc_mkt_pda, _) = market_pda(&btc_params.market_id);
    let (sol_mkt_pda, _) = market_pda(&sol_1h_params.market_id);
    let (sol_4h_pda, _) = market_pda(&sol_4h_params.market_id);
    let (sol_ring_pda, _) = price_ring_pda(&sol_mkt_pda);

    env.create_market(btc_params, Some(btc_pyth)).unwrap();
    env.create_market(sol_1h_params, Some(sol_pyth)).unwrap();
    env.create_market(sol_4h_params, Some(sol_pyth)).unwrap();

    let btc_mkt =
        Market::try_deserialize(&mut env.svm.get_account(&btc_mkt_pda).unwrap().data.as_slice())
            .unwrap();
    let sol_mkt =
        Market::try_deserialize(&mut env.svm.get_account(&sol_mkt_pda).unwrap().data.as_slice())
            .unwrap();
    let sol_4h_mkt =
        Market::try_deserialize(&mut env.svm.get_account(&sol_4h_pda).unwrap().data.as_slice())
            .unwrap();
    let sol_ring = PriceRing::try_deserialize(
        &mut env.svm.get_account(&sol_ring_pda).unwrap().data.as_slice(),
    )
    .unwrap();

    assert_eq!(btc_mkt.feed_id, PYTH_BTC_USD_FEED_ID);
    assert_eq!(sol_mkt.feed_id, PYTH_SOL_USD_FEED_ID);
    assert_eq!(sol_4h_mkt.feed_id, PYTH_SOL_USD_FEED_ID);
    assert_eq!(sol_ring.feed_id, PYTH_SOL_USD_FEED_ID);
    assert_eq!(sol_mkt.start_price, 5_900_000_000);

    // Feed isolation: cannot buy SOL market with BTC Pyth account, or BTC market with SOL Pyth account
    let (alice, alice_ata) = env.new_trader(500 * ONE_USDC);
    let (bob, bob_ata) = env.new_trader(500 * ONE_USDC);
    set_clock(&mut env.svm, BASE_TS + 150);
    write_mock_pyth(
        &mut env.svm,
        sol_pyth,
        MockPythSpec {
            publish_time: BASE_TS + 148,
            ..sol_spec
        },
    );
    env.update_pyth(9_500_000_000_000, 50_000_000, -8, BASE_TS + 148);

    assert!(env
        .buy_with_pyth(
            sol_mkt_pda,
            &alice,
            alice_ata,
            OUTCOME_UP,
            10 * ONE_USDC,
            1,
            Some(btc_pyth)
        )
        .is_err());
    assert!(env
        .buy_with_pyth(
            btc_mkt_pda,
            &alice,
            alice_ata,
            OUTCOME_UP,
            10 * ONE_USDC,
            1,
            Some(sol_pyth)
        )
        .is_err());

    env.buy_with_pyth(
        sol_mkt_pda,
        &alice,
        alice_ata,
        OUTCOME_UP,
        25 * ONE_USDC,
        1,
        Some(sol_pyth),
    )
    .unwrap();
    env.buy_with_pyth(
        sol_mkt_pda,
        &bob,
        bob_ata,
        OUTCOME_DOWN,
        10 * ONE_USDC,
        1,
        Some(sol_pyth),
    )
    .unwrap();

    // Pre-end checkpoint fails if fed BTC Pyth account; succeeds with SOL Pyth account
    let keeper = Keypair::new_from_array(env.keeper.to_bytes()[..32].try_into().unwrap());
    set_clock(&mut env.svm, sol_1h_params.end_time - 2);
    env.update_pyth(
        9_500_000_000_000,
        50_000_000,
        -8,
        sol_1h_params.end_time - 4,
    );
    write_mock_pyth(
        &mut env.svm,
        sol_pyth,
        MockPythSpec {
            price: 6_250_000_000, // $62.50 > $59.00 strike -> UP
            publish_time: sol_1h_params.end_time - 5,
            ..sol_spec
        },
    );
    assert!(env
        .post_checkpoint_as_with_pyth(&keeper, sol_mkt_pda, btc_pyth)
        .is_err());
    env.post_checkpoint_as_with_pyth(&keeper, sol_mkt_pda, sol_pyth)
        .unwrap();

    // Post-end bracketing checkpoint -> propose UP -> finalize -> redeem
    set_clock(&mut env.svm, sol_1h_params.end_time + 15);
    write_mock_pyth(
        &mut env.svm,
        sol_pyth,
        MockPythSpec {
            price: 6_280_000_000,
            publish_time: sol_1h_params.end_time + 12,
            ..sol_spec
        },
    );
    env.post_checkpoint_as_with_pyth(&keeper, sol_mkt_pda, sol_pyth)
        .unwrap();

    let resolver = Keypair::new_from_array(env.resolver.to_bytes()[..32].try_into().unwrap());
    let prop_meta = env
        .propose_outcome(
            &resolver,
            env.resolver_usdc,
            sol_mkt_pda,
            OUTCOME_UP,
            "pyth:sol:6250000000",
            true,
        )
        .unwrap();
    let prop_evt: OutcomeProposed = find_anchor_event(&prop_meta).unwrap();
    assert_eq!(prop_evt.end_price, 6_250_000_000);

    set_clock(&mut env.svm, prop_evt.dispute_deadline + 1);
    let stranger = Keypair::new();
    env.svm.airdrop(&stranger.pubkey(), 1_000_000_000).unwrap();
    env.finalize_and_sweep(&stranger, sol_mkt_pda, Some(env.resolver_usdc), None)
        .unwrap();

    let alice_before = read_token_amount(&env.svm, &alice_ata);
    let r_alice = env.redeem(&alice, alice_ata, sol_mkt_pda).unwrap();
    let r_evt: PositionRedeemed = find_anchor_event(&r_alice).unwrap();
    assert!(r_evt.payout > 25 * ONE_USDC);
    assert_eq!(
        read_token_amount(&env.svm, &alice_ata),
        alice_before + r_evt.payout
    );
    env.assert_global_solvency();
}

#[test]
fn test_update_price_feeds_and_legacy_zero_market_feed_compat() {
    let mut env = TestEnv::new(5_000 * ONE_USDC, 500 * ONE_USDC, 2_000 * ONE_USDC);
    let authority = Keypair::new_from_array(env.authority.to_bytes()[..32].try_into().unwrap());
    let keeper = Keypair::new_from_array(env.keeper.to_bytes()[..32].try_into().unwrap());
    let btc_pyth = env.pyth_feed;
    let sol_pyth = Pubkey::new_unique();

    let sol_spec = MockPythSpec {
        owner: PYTH_RECEIVER_PROGRAM_ID,
        discriminator: PYTH_PRICE_UPDATE_V2_DISCRIMINATOR,
        verification_level: 1,
        feed_id: PYTH_SOL_USD_FEED_ID,
        price: 5_900_000_000,
        conf: 2_500_000,
        exponent: -8,
        publish_time: BASE_TS - 2,
    };
    write_mock_pyth(&mut env.svm, sol_pyth, sol_spec);

    // Simulate upgraded Devnet Config where pyth_sol_feed_id begins as [0u8; 32]
    let (cfg_pda, _) = config_pda();
    let mut cfg_acc = env.svm.get_account(&cfg_pda).unwrap();
    let cfg_len = cfg_acc.data.len();
    cfg_acc.data[cfg_len - 32..cfg_len].fill(0);
    env.svm.set_account(cfg_pda, cfg_acc).unwrap();

    // SOL creation blocked while Config.pyth_sol_feed_id is zeroed
    let sol_params = build_price_1h_params(100 * ONE_USDC, BASE_TS, 21);
    assert!(env.create_market(sol_params, Some(sol_pyth)).is_err());

    // Non-authority and zero feed rejected
    assert!(env
        .update_price_feeds(
            &keeper,
            UpdatePriceFeedsParams {
                pyth_btc_feed_id: None,
                pyth_sol_feed_id: Some(PYTH_SOL_USD_FEED_ID),
            }
        )
        .is_err());
    assert!(env
        .update_price_feeds(
            &authority,
            UpdatePriceFeedsParams {
                pyth_btc_feed_id: None,
                pyth_sol_feed_id: Some([0u8; 32]),
            }
        )
        .is_err());

    // Authority sets pyth_sol_feed_id and emits PriceFeedsUpdatedEvent
    let meta = env
        .update_price_feeds(
            &authority,
            UpdatePriceFeedsParams {
                pyth_btc_feed_id: None,
                pyth_sol_feed_id: Some(PYTH_SOL_USD_FEED_ID),
            },
        )
        .unwrap();
    let evt: PriceFeedsUpdatedEvent = find_anchor_event(&meta).unwrap();
    assert_eq!(evt.pyth_btc_feed_id, PYTH_BTC_USD_FEED_ID);
    assert_eq!(evt.pyth_sol_feed_id, PYTH_SOL_USD_FEED_ID);

    // SOL creation succeeds now
    env.create_market(sol_params, Some(sol_pyth)).unwrap();

    // Create BTC market and simulate a pre-upgrade legacy Market where Market.feed_id == [0u8; 32]
    let btc_params = build_price_1h_params(100 * ONE_USDC, BASE_TS, 22);
    let (btc_mkt_pda, _) = market_pda(&btc_params.market_id);
    env.create_market(btc_params, Some(btc_pyth)).unwrap();
    let mut legacy_raw = env.svm.get_account(&btc_mkt_pda).unwrap();
    let mut legacy_decoded = Market::try_deserialize(&mut legacy_raw.data.as_slice()).unwrap();
    legacy_decoded.feed_id = [0u8; 32];
    let mut rewritten = legacy_raw.data[..8].to_vec();
    anchor_lang::AnchorSerialize::serialize(&legacy_decoded, &mut rewritten).unwrap();
    legacy_raw.data[..rewritten.len()].copy_from_slice(&rewritten);
    env.svm.set_account(btc_mkt_pda, legacy_raw).unwrap();

    // Legacy zeroed market.feed_id falls back cleanly to Config.pyth_btc_feed_id
    let (trader, trader_ata) = env.new_trader(200 * ONE_USDC);
    set_clock(&mut env.svm, BASE_TS + 150);
    env.update_pyth(9_500_000_000_000, 50_000_000, -8, BASE_TS + 148);
    env.buy_with_pyth(
        btc_mkt_pda,
        &trader,
        trader_ata,
        OUTCOME_UP,
        10 * ONE_USDC,
        1,
        Some(btc_pyth),
    )
    .unwrap();
    env.post_checkpoint_as_with_pyth(&keeper, btc_mkt_pda, btc_pyth)
        .unwrap();
}
