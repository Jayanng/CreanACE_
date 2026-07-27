/** On-chain addresses for Monad Testnet (chainId 10143). Generated from forge deploy. */
export const monadTestnetDeployments = {
  network: 'monad-testnet',
  chainId: 10143,
  rpcUrl: 'https://testnet-rpc.monad.xyz',
  explorer: 'https://testnet.monadvision.com',
  blockNumber: 48529419,
  timestamp: 1785152593,
  deployer: '0x1752cF1A7321bCbD66Ace5eF00AC237C84F3Fe53' as const,
  attestor: '0x1752cF1A7321bCbD66Ace5eF00AC237C84F3Fe53' as const,
  ATokenRegistry: '0x2A577CADac360b0276Eb6b5c60823D85863Ca588' as const,
  AuditEmitter: '0x106e95101339b5FC9b607977C669b95049eaeAe9' as const,
  ComplianceEngine: '0xa4C6134ef77A4762efC08E8DC51a2aBE3F6763BE' as const,
  ATokenFactory: '0xA90ECF67983FFcC9b9a444dbEb4e7332b1dB7F3F' as const,
  SecondaryMarket: '0x76cD8D8B56231F01A311e87bF16E51fD19C4C782' as const,
  MockUSDC: '0x589fb1235d593bEC80921739E7d6C2442fCaA88D' as const,
  txHashes: [
    '0xbf4226ccffd5371da6869d3d77a47557ceac201c3d9bad72b17e7f11b762eb3e',
    '0x593931d80887995d67d8759f09019d7e300ca69c24c47497c69ee24f17fa1e5f',
    '0x6123731692522b8dea6ebd5f9ec00a8297fa2219bd52c98e0d271ff5fc703aa4',
    '0x194da4384936a9d354bbf010889c87b8ba459f76109c8141925cb323cfd615a1',
    '0xad2e4dd091fa253369644dbba4c4fbcae5cfe4155856e47450878ec321984eac',
    '0x040effaacefe3ddd9683df60dd7728410a5858b9d0e1ac23bc584624ba0e07c7',
    '0x2952e2bde45bbf3800b9edede0d1a35f9589e91dc0ef2053c9556171ff5c9421',
    '0x526350c30584bec549486c5cf6f55f6b70130498b5980c23bbf9760968535eec',
    '0xa487c036c0cc24aece69f77346119c2915f1d1f01944e13465dfe8646b7044b8',
  ],
} as const;

export type MonadTestnetDeployments = typeof monadTestnetDeployments;
