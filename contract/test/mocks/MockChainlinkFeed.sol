// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IAggregatorV3} from "../../src/interfaces/IAggregatorV3.sol";

/// @title MockChainlinkFeed
/// @notice Supports historical roundId queries, phaseId + 1 rollovers, and stale/invalid rounds.
contract MockChainlinkFeed is IAggregatorV3 {
    struct Round {
        int256 answer;
        uint256 startedAt;
        uint256 updatedAt;
        bool exists;
    }

    uint8 public immutable override decimals;
    uint80 public latestRoundId;
    mapping(uint80 => Round) private _rounds;

    constructor(uint8 decimals_) {
        decimals = decimals_;
    }

    function setRound(uint16 phaseId, uint64 aggregatorRoundId, int256 answer, uint256 updatedAt)
        external
        returns (uint80 proxyRoundId)
    {
        proxyRoundId = (uint80(phaseId) << 64) | uint80(aggregatorRoundId);
        _rounds[proxyRoundId] =
            Round({answer: answer, startedAt: updatedAt, updatedAt: updatedAt, exists: true});
        if (proxyRoundId >= latestRoundId) {
            latestRoundId = proxyRoundId;
        }
    }

    function getRoundData(uint80 _roundId)
        external
        view
        override
        returns (
            uint80 roundId,
            int256 answer,
            uint256 startedAt,
            uint256 updatedAt,
            uint80 answeredInRound
        )
    {
        Round memory r = _rounds[_roundId];
        require(r.exists, "No data present");
        return (_roundId, r.answer, r.startedAt, r.updatedAt, _roundId);
    }

    function latestRoundData()
        external
        view
        override
        returns (
            uint80 roundId,
            int256 answer,
            uint256 startedAt,
            uint256 updatedAt,
            uint80 answeredInRound
        )
    {
        Round memory r = _rounds[latestRoundId];
        require(r.exists, "No data present");
        return (latestRoundId, r.answer, r.startedAt, r.updatedAt, latestRoundId);
    }
}
