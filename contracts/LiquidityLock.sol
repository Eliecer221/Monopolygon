// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IERC20Lockable {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}

/// @title LiquidityLock
/// @notice Bloqueo temporal e inmutable de tokens LP. Sin owner, sin admin y sin
///         retirada anticipada: solo el beneficiary puede liberar después de la fecha.
contract LiquidityLock {
    IERC20Lockable public immutable lpToken;
    address public immutable beneficiary;
    uint256 public unlockTime;
    uint256 public lockedAmount;
    bool public released;

    event Locked(address indexed sender, uint256 amount, uint256 unlockTime);
    event Released(address indexed beneficiary, uint256 amount);
    event Extended(uint256 newUnlockTime);

    constructor(address _lpToken, address _beneficiary, uint256 _unlockTime) {
        require(_lpToken != address(0), "LP token cero");
        require(_beneficiary != address(0), "beneficiary cero");
        require(_unlockTime > block.timestamp, "fecha en el pasado");
        lpToken = IERC20Lockable(_lpToken);
        beneficiary = _beneficiary;
        unlockTime = _unlockTime;
    }

    function lock(uint256 amount) external {
        require(!released, "ya liberado");
        require(amount > 0, "cantidad cero");
        require(lpToken.transferFrom(msg.sender, address(this), amount), "transferencia fallida");
        lockedAmount += amount;
        emit Locked(msg.sender, amount, unlockTime);
    }

    function release() external {
        require(!released, "ya liberado");
        require(block.timestamp >= unlockTime, "todavia bloqueado");
        require(msg.sender == beneficiary, "no es el beneficiary");
        uint256 amount = lpToken.balanceOf(address(this));
        require(amount > 0, "nada que liberar");
        released = true;
        require(lpToken.transfer(beneficiary, amount), "transferencia fallida");
        emit Released(beneficiary, amount);
    }

    function extend(uint256 newUnlockTime) external {
        require(msg.sender == beneficiary, "no es el beneficiary");
        require(!released, "ya liberado");
        require(newUnlockTime > unlockTime, "solo se puede extender");
        unlockTime = newUnlockTime;
        emit Extended(newUnlockTime);
    }
}
