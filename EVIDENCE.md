# Evidence

Real transactions on Stellar testnet, made by `npm run evidence` on 2026-12-28T02:10:26.889Z.
Testnet is reset from time to time. If a link stops working, run the command again.

| Step | What it proves | Transaction |
| --- | --- | --- |
| Direct payment | A ready account is paid at once (O1) | [`416e7c473b8b4beca3283ff56c56dbfcfec9293ab0ccda5b8790128499eb9576`](https://stellar.expert/explorer/testnet/tx/416e7c473b8b4beca3283ff56c56dbfcfec9293ab0ccda5b8790128499eb9576) |
| Held payment | Sending to an account that does not exist does not fail (O1) | [`e935f7f9de71304077d24810e66cce529e0c5f009769278d2e5b9cdb44196c28`](https://stellar.expert/explorer/testnet/tx/e935f7f9de71304077d24810e66cce529e0c5f009769278d2e5b9cdb44196c28) |
| Sponsored claim | The recipient signs once and pays nothing (O2) | [`d271c2b9a36af9bd71e4b48f7ac832d3514e90d0e2ec18e2947a105a3f3f6979`](https://stellar.expert/explorer/testnet/tx/d271c2b9a36af9bd71e4b48f7ac832d3514e90d0e2ec18e2947a105a3f3f6979) |
| Sent on | The same recipient sends 1 USDC onward with 0 XLM (O5) | [`d3e3ebd602e3db15d46c09de0873cf45883795a3680fac7bd8387b301f4f426a`](https://stellar.expert/explorer/testnet/tx/d3e3ebd602e3db15d46c09de0873cf45883795a3680fac7bd8387b301f4f426a) |
| Held, never claimed | A second payment that nobody claims | [`3d596d389e186ea3d4017e9d16b87aa927787d5b4295d33b2c3ac3cf1d9650a9`](https://stellar.expert/explorer/testnet/tx/3d596d389e186ea3d4017e9d16b87aa927787d5b4295d33b2c3ac3cf1d9650a9) |
| Returned to sender | The sender takes it back after 20 seconds, 7 days in the app (O3) | [`c3c5322c3c9bfdc07c2fa88a3c54daabda616e3ff9cbcecf3dafc7e6d26319f2`](https://stellar.expert/explorer/testnet/tx/c3c5322c3c9bfdc07c2fa88a3c54daabda616e3ff9cbcecf3dafc7e6d26319f2) |

The recipient `GCR2S5IRKBG3MQ62ZLINMYW53D3L3W4ZPK3ZOLR3RPBI554HMAMKJRSK` held:

- after the claim: 5.0000000 USDC and 0.0000000 XLM
- after sending on: 4.0000000 USDC and 0.0000000 XLM
