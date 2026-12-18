# WhatsOnChain APIs

## Blockchain Data API

### Product overview

The WhatsOnChain Blockchain Data API is a REST and WebSocket API service that gives real-time and historical access to the Bitcoin SV (BSV) blockchain. It works as a developer backend for inspecting on-chain data and interacting with the BSV network.

### What it does

- **Chain and block inspection:** retrieve block headers, full block details, network statistics and chain state on both Mainnet and Testnet.
- **Transaction management:** query transactions, mempool data, spent and unspent transaction outputs (UTXOs) and scripts, and broadcast new transactions directly to the BSV network.
- **Address and token analytics:** look up address histories and token protocols (beta), and stream live updates over WebSockets.
- **Infrastructure services:** reliable, scalable query endpoints, with tiers ranging from free access to high-volume enterprise rate limits.

### Who it is for

- **BSV developers and engineers** building wallets, decentralised applications (dApps) or analytics platforms that need reliable on-chain data and transaction broadcasting without running a full node.
- **Blockchain enterprises and services** that need high-throughput, dedicated rate limits to track user balances, process incoming and outgoing payments, or index network activity at scale.
- **Researchers and analysts** looking for structured data on BSV blocks, mempool status, address balances and script execution history.

### Testing the Blockchain Data API

I ran some of the APIs using the Postman link. I liked that the APIs were already documented, so I did not have to write the requests myself.

| Endpoint | Result |
|---|---|
| Get blockchain info | Got the expected response |
| Get fee recommendation | Got the expected response |
| Get by transaction hash | Got a response; I noticed that `txid` and `hash` have the same value |

---

## Record Anchor API

The Record Anchor API lets you prove a record existed, unchanged, at a specific point in time. It anchors the SHA-256 hash of a record in a BSV transaction. You don't need a wallet to use it.

### What it does

- You hash a record (SHA-256) and send only the hash.
- WhatsOnChain builds, pays for and broadcasts a BSV transaction that puts the hash on chain.
- You get back a proof. Later, you can check that the original record matches the anchored hash using public block headers, without relying on WhatsOnChain.
- The record itself never leaves your systems.

### Who it is for

- Businesses and developers who need tamper-evident records, such as audit logs, contracts, compliance documents, and supply-chain or medical records.
- Teams that want blockchain timestamping without holding BSV or running wallet or node infrastructure.
- Paid API users only: there is no free or anonymous access.

### POC 1

Live demo: <https://record-anchor-demo.vercel.app/>

---

## Broadcaster API

The Broadcaster API submits transactions to the BSV network and tracks each one through its lifecycle, from intake until it is mined, returning the merkle proof once it is in a block.

### What it does

- **Transaction submission and lifecycle tracking:** submits transactions directly to the BSV network and tracks them through their full lifecycle until they are mined into a block.
- **Status updates and merkle proofs:** gives real-time status updates and produces verifiable merkle proofs once transactions are confirmed on chain.
- **ARC compatibility:** fully compatible with the ARC transaction-processing standard for reliable, standardised BSV broadcasting.

### Who it is for

- **BSV developers and engineers** who need dependable transaction submission, live lifecycle tracking and merkle proof retrieval.
- **Blockchain enterprises and high-volume services** that need robust batch processing and reliable transaction broadcasting at scale.
