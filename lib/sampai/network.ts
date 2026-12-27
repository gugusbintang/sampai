import { Asset, Horizon, Networks } from "@stellar/stellar-sdk";

export const HORIZON_URL = "https://horizon-testnet.stellar.org";
export const NETWORK_PASSPHRASE = Networks.TESTNET;

/** Circle's official USDC on Stellar testnet. */
export const USDC = new Asset("USDC", "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5");

export const MIN_AMOUNT = "1";
export const DEFAULT_RECLAIM_SECONDS = 604_800;
/** How long a transaction stays valid after it is built. */
export const TX_LIFETIME_SECONDS = 120;
/** Highest fee offered per operation, in stroops. The network usually charges far less. */
export const FEE_PER_OPERATION = 10_000;

export const horizon = new Horizon.Server(HORIZON_URL);

export const explorerTxUrl = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;
