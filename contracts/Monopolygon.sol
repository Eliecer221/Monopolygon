// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title Monopolygon ($MPOLY)
/// @notice Token ERC-20 del juego con minado por mundo y una caja de
///         administración del 20% en cada minado.
/// @dev Sin dependencias externas: se compila con cualquier solc 0.8.24+.
contract Monopolygon {
    string public constant name = "Monopolygon";
    string public constant symbol = "MPOLY";
    uint8 public constant decimals = 18;

    uint256 public constant MAX_SUPPLY = 21_000_000 ether;
    uint256 public constant BASE_REWARD = 10 ether;
    uint256 public constant FEE_BPS = 2_000; // 20% para la caja de administración
    uint256 public constant BPS = 10_000;
    uint256 public constant COOLDOWN = 60; // segundos entre minados

    address public admin;
    bool public paused;
    uint256 public totalSupply;
    uint256 public adminBox;

    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    mapping(address => uint256) public lastMine;
    mapping(uint8 => uint256) public worldMultiplierBps;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);
    event Mined(address indexed player, uint8 indexed worldId, uint256 gross, uint256 fee);
    event AdminChanged(address indexed previousAdmin, address indexed newAdmin);
    event WorldUpdated(uint8 indexed worldId, uint256 multiplierBps);
    event AdminBoxWithdrawn(address indexed admin, uint256 amount);
    event Paused(bool paused);

    modifier onlyAdmin() {
        require(msg.sender == admin, "solo administracion");
        _;
    }

    constructor(uint256 initialSupply) {
        require(initialSupply <= MAX_SUPPLY, "tope excedido");
        admin = msg.sender;
        worldMultiplierBps[0] = 3_000; // Reino Voxel Esmeralda x3.0
        worldMultiplierBps[1] = 3_400; // Fortaleza Mazinger Z x3.4
        worldMultiplierBps[2] = 3_100; // Mansión Medianoche x3.1
        worldMultiplierBps[3] = 2_800; // Colina Esmeralda 91 x2.8
        worldMultiplierBps[4] = 3_600; // Torre Fantasmagórico x3.6
        worldMultiplierBps[5] = 4_000; // Ciudadela Satoshi x4.0
        if (initialSupply > 0) _mint(msg.sender, initialSupply);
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

    /// @notice Mina en un mundo: 80% para el jugador y 20% para la caja.
    function claimMining(uint8 worldId) external returns (uint256 net, uint256 fee) {
        require(!paused, "juego pausado");
        uint256 multiplier = worldMultiplierBps[worldId];
        require(multiplier > 0, "mundo desconocido");
        require(block.timestamp >= lastMine[msg.sender] + COOLDOWN, "taladro enfriando");

        uint256 gross = (BASE_REWARD * multiplier) / 1_000;
        fee = (BASE_REWARD * multiplier * FEE_BPS) / (1_000 * BPS);
        net = gross - fee;
        require(totalSupply + gross <= MAX_SUPPLY, "tope alcanzado");

        lastMine[msg.sender] = block.timestamp;
        adminBox += fee;
        _mint(msg.sender, net);
        _mint(address(this), fee);
        emit Mined(msg.sender, worldId, gross, fee);
    }

    function setWorldMultiplier(uint8 worldId, uint256 multiplierBps) external onlyAdmin {
        require(multiplierBps >= 100 && multiplierBps <= 10_000, "multiplicador fuera de rango");
        worldMultiplierBps[worldId] = multiplierBps;
        emit WorldUpdated(worldId, multiplierBps);
    }

    function setAdmin(address newAdmin) external onlyAdmin {
        require(newAdmin != address(0), "administrador invalido");
        emit AdminChanged(admin, newAdmin);
        admin = newAdmin;
    }

    function setPaused(bool value) external onlyAdmin {
        paused = value;
        emit Paused(value);
    }

    /// @notice Retira la caja del 20% que ya se acuñó a favor del administrador.
    function withdrawAdminBox() external onlyAdmin returns (uint256 amount) {
        amount = adminBox;
        adminBox = 0;
        _transfer(address(this), msg.sender, amount);
        emit AdminBoxWithdrawn(msg.sender, amount);
    }

    function _transfer(address from, address to, uint256 value) internal {
        require(from != address(0), "origen invalido");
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
        require(totalSupply + value <= MAX_SUPPLY, "tope alcanzado");
        totalSupply += value;
        unchecked {
            balanceOf[to] += value;
        }
        emit Transfer(address(0), to, value);
    }
}
