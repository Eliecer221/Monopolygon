// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title monopolygon (mpoly)
/// @notice ERC-20 con minería autorizada por un oráculo. El contrato paga de
///         su propio fondo y solo acepta vales firmados por `reportSigner`.
/// @dev Sin dependencias externas. El digest se firma con el prefijo estándar
///      de Ethereum (`signMessage`) para que `verifyMessage` coincida.
contract MonopolygonMiningV2 {
    string public constant name = "monopolygon";
    string public constant symbol = "mpoly";
    uint8 public constant decimals = 18;

    uint256 public constant MAX_SUPPLY = 21_000_000 ether;
    uint256 public constant BPS = 10_000;
    uint256 public constant RELAY_WEIGHT = 5;
    uint256 public constant STORE_WEIGHT = 8;
    uint256 public constant UPTIME_WEIGHT = 1;
    uint256 public constant CALL_WEIGHT = 10;
    uint256 public constant REPUTATION_WEIGHT = 3;
    uint256 public constant YEAR = 365 days;
    uint256 private constant SECP256K1N_HALF =
        0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0;

    address public owner;
    address public reportSigner;
    bool public paused;

    uint256 public immutable startTime;
    uint256 public immutable halvingInterval;
    uint256 public immutable rewardFactor;
    uint256 public annualMintCap;
    uint256 public maxRewardPerClaim;
    uint256 public claimCooldown;
    uint256 public liquidityAllocation;
    uint256 public liquidityBps;
    uint256 public yearStart;
    uint256 public paidThisYear;

    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    mapping(address => uint256) public lastClaim;
    mapping(bytes32 => bool) public usedReports;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);
    event MiningClaimed(
        address indexed user,
        bytes32 indexed reportHash,
        uint256 reward,
        uint256 relayUnits,
        uint256 storeUnits,
        uint256 uptimeUnits,
        uint256 callUnits,
        uint256 reputationUnits
    );
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event ReportSignerChanged(address indexed previousSigner, address indexed newSigner);
    event PausedChanged(bool paused);
    event ClaimLimitsChanged(uint256 maxRewardPerClaim, uint256 claimCooldown);
    event AnnualMintCapChanged(uint256 annualMintCap);
    event LiquidityAllocated(address indexed wallet, uint256 amount);

    modifier onlyOwner() {
        require(msg.sender == owner, "solo owner");
        _;
    }

    constructor(
        address _reportSigner,
        uint256 _totalSupply,
        uint256 _liquidityBps,
        address _liquidityWallet,
        uint256 _halvingInterval,
        uint256 _rewardFactor,
        uint256 _annualMintCap
    ) {
        require(_reportSigner != address(0), "firmante invalido");
        require(_totalSupply > 0 && _totalSupply <= MAX_SUPPLY, "suministro invalido");
        require(_liquidityBps <= 5_000, "liquidez excesiva");
        require(_liquidityWallet != address(0), "wallet liquidez invalida");
        require(_halvingInterval > 0, "halving invalido");
        require(_rewardFactor > 0, "factor invalido");

        uint256 liquidity = (_totalSupply * _liquidityBps) / BPS;
        uint256 rewards = _totalSupply - liquidity;
        require(rewards > 0, "fondo invalido");
        require(_annualMintCap > 0 && _annualMintCap <= rewards, "tope anual invalido");

        owner = msg.sender;
        reportSigner = _reportSigner;
        startTime = block.timestamp;
        yearStart = block.timestamp;
        halvingInterval = _halvingInterval;
        rewardFactor = _rewardFactor;
        annualMintCap = _annualMintCap;
        liquidityAllocation = liquidity;
        liquidityBps = _liquidityBps;
        maxRewardPerClaim = 10_000 ether;
        claimCooldown = 60;

        if (liquidity > 0) {
            _mint(_liquidityWallet, liquidity);
            emit LiquidityAllocated(_liquidityWallet, liquidity);
        }
        _mint(address(this), rewards);
    }

    function transfer(address to, uint256 value) external returns (bool) {
        _transfer(msg.sender, to, value);
        return true;
    }

    function approve(address spender, uint256 value) external returns (bool) {
        allowance[msg.sender][spender] = value;
        emit Approval(msg.sender, spender, value);
        return true;
    }

    function transferFrom(address from, address to, uint256 value) external returns (bool) {
        uint256 allowed = allowance[from][msg.sender];
        require(allowed >= value, "permiso insuficiente");
        if (allowed != type(uint256).max) allowance[from][msg.sender] = allowed - value;
        _transfer(from, to, value);
        return true;
    }

    function scoreOf(
        uint256 relayUnits,
        uint256 storeUnits,
        uint256 uptimeUnits,
        uint256 callUnits,
        uint256 reputationUnits
    ) public pure returns (uint256) {
        return
            relayUnits *
            RELAY_WEIGHT +
            storeUnits *
            STORE_WEIGHT +
            uptimeUnits *
            UPTIME_WEIGHT +
            callUnits *
            CALL_WEIGHT +
            reputationUnits *
            REPUTATION_WEIGHT;
    }

    function rewardFor(
        uint256 relayUnits,
        uint256 storeUnits,
        uint256 uptimeUnits,
        uint256 callUnits,
        uint256 reputationUnits
    ) public view returns (uint256) {
        uint256 score = scoreOf(relayUnits, storeUnits, uptimeUnits, callUnits, reputationUnits);
        uint256 halvings = (block.timestamp - startTime) / halvingInterval;
        uint256 reward = (score * rewardFactor) >> halvings;
        if (reward > maxRewardPerClaim) reward = maxRewardPerClaim;
        uint256 remaining = remainingAnnualCap();
        if (reward > remaining) reward = remaining;
        return reward;
    }

    function remainingAnnualCap() public view returns (uint256) {
        if (block.timestamp >= yearStart + YEAR) return annualMintCap;
        return annualMintCap > paidThisYear ? annualMintCap - paidThisYear : 0;
    }

    function rewardPool() external view returns (uint256) {
        return balanceOf[address(this)];
    }

    function voucherDigest(
        address user,
        bytes32 reportHash,
        uint256 relayUnits,
        uint256 storeUnits,
        uint256 uptimeUnits,
        uint256 callUnits,
        uint256 reputationUnits,
        uint256 deadline
    ) public view returns (bytes32) {
        return
            keccak256(
                abi.encode(
                    uint256(block.chainid),
                    address(this),
                    user,
                    reportHash,
                    relayUnits,
                    storeUnits,
                    uptimeUnits,
                    callUnits,
                    reputationUnits,
                    deadline
                )
            );
    }

    function claimMiningReward(
        bytes32 reportHash,
        uint256 relayUnits,
        uint256 storeUnits,
        uint256 uptimeUnits,
        uint256 callUnits,
        uint256 reputationUnits,
        uint256 deadline,
        bytes calldata signature
    ) external {
        require(!paused, "pausado");
        require(deadline >= block.timestamp, "vale caducado");
        require(!usedReports[reportHash], "informe usado");
        require(block.timestamp >= lastClaim[msg.sender] + claimCooldown, "espera entre cobros");

        bytes32 digest = voucherDigest(
            msg.sender,
            reportHash,
            relayUnits,
            storeUnits,
            uptimeUnits,
            callUnits,
            reputationUnits,
            deadline
        );
        require(_recover(digest, signature) == reportSigner, "firma invalida");

        _rollYear();
        uint256 reward = rewardFor(
            relayUnits,
            storeUnits,
            uptimeUnits,
            callUnits,
            reputationUnits
        );
        require(reward > 0, "sin recompensa");
        require(balanceOf[address(this)] >= reward, "fondo insuficiente");

        usedReports[reportHash] = true;
        lastClaim[msg.sender] = block.timestamp;
        paidThisYear += reward;
        _transfer(address(this), msg.sender, reward);
        emit MiningClaimed(
            msg.sender,
            reportHash,
            reward,
            relayUnits,
            storeUnits,
            uptimeUnits,
            callUnits,
            reputationUnits
        );
    }

    function transferOwnership(address newOwner) external onlyOwner {
        require(newOwner != address(0) && newOwner != address(this), "owner invalido");
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }

    function setReportSigner(address newSigner) external onlyOwner {
        require(newSigner != address(0), "firmante invalido");
        emit ReportSignerChanged(reportSigner, newSigner);
        reportSigner = newSigner;
    }

    function setPaused(bool value) external onlyOwner {
        paused = value;
        emit PausedChanged(value);
    }

    function setClaimLimits(uint256 _maxRewardPerClaim, uint256 _claimCooldown) external onlyOwner {
        require(_maxRewardPerClaim > 0, "tope invalido");
        maxRewardPerClaim = _maxRewardPerClaim;
        claimCooldown = _claimCooldown;
        emit ClaimLimitsChanged(_maxRewardPerClaim, _claimCooldown);
    }

    function setAnnualMintCap(uint256 value) external onlyOwner {
        require(value > 0 && value <= MAX_SUPPLY, "tope invalido");
        annualMintCap = value;
        emit AnnualMintCapChanged(value);
    }

    function _rollYear() internal {
        if (block.timestamp >= yearStart + YEAR) {
            uint256 elapsedYears = (block.timestamp - yearStart) / YEAR;
            yearStart += elapsedYears * YEAR;
            paidThisYear = 0;
        }
    }

    function _recover(bytes32 digest, bytes memory signature) internal pure returns (address) {
        require(signature.length == 65, "firma invalida");
        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly {
            r := mload(add(signature, 32))
            s := mload(add(signature, 64))
            v := byte(0, mload(add(signature, 96)))
        }
        if (v < 27) v += 27;
        require(v == 27 || v == 28, "firma invalida");
        require(uint256(s) <= SECP256K1N_HALF, "firma invalida");
        address recovered = ecrecover(
            keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", digest)),
            v,
            r,
            s
        );
        require(recovered != address(0), "firma invalida");
        return recovered;
    }

    function _transfer(address from, address to, uint256 value) internal {
        require(to != address(0), "destino invalido");
        uint256 balance = balanceOf[from];
        require(balance >= value, "saldo insuficiente");
        unchecked {
            balanceOf[from] = balance - value;
            balanceOf[to] += value;
        }
        emit Transfer(from, to, value);
    }

    function _mint(address to, uint256 value) internal {
        require(to != address(0), "destino invalido");
        totalSupply += value;
        unchecked {
            balanceOf[to] += value;
        }
        emit Transfer(address(0), to, value);
    }
}
