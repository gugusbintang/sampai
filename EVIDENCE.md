# Evidence

Real transactions on Stellar testnet, made by `npm run evidence` on 2027-01-01T07:38:56.583Z.
Testnet is reset from time to time. If a link stops working, run the command again.

| Step | What it proves | Transaction |
| --- | --- | --- |
| Direct payment | A ready account is paid at once (O1) | [`1bca2a72127df0e4951e7beeed099e98491cefbcdb8dc75cff23c5486b14450e`](https://stellar.expert/explorer/testnet/tx/1bca2a72127df0e4951e7beeed099e98491cefbcdb8dc75cff23c5486b14450e) |
| Held payment | Sending to an account that does not exist does not fail (O1) | [`73429878494ab554513ffd4d695a0e449dfa23a2fe52f07a10ca6eda35013a6b`](https://stellar.expert/explorer/testnet/tx/73429878494ab554513ffd4d695a0e449dfa23a2fe52f07a10ca6eda35013a6b) |
| Sponsored claim | The recipient signs once and pays nothing (O2) | [`d3a82c36f5ce18113cc823a831717ba3a8f91b46b72f6e3d36e676b1a37fc642`](https://stellar.expert/explorer/testnet/tx/d3a82c36f5ce18113cc823a831717ba3a8f91b46b72f6e3d36e676b1a37fc642) |
| Sent on | The same recipient sends 1 USDC onward with 0 XLM (O5) | [`831c8262a96e5b2457577d37f057d02268840fbb406bc6f3712ef21364997737`](https://stellar.expert/explorer/testnet/tx/831c8262a96e5b2457577d37f057d02268840fbb406bc6f3712ef21364997737) |
| Held, never claimed | A second payment that nobody claims | [`3eedbe1ef65ae79351d17a13202411503cb192a1266b3b4b21c18f5a4ae1cc19`](https://stellar.expert/explorer/testnet/tx/3eedbe1ef65ae79351d17a13202411503cb192a1266b3b4b21c18f5a4ae1cc19) |
| Returned to sender | The sender takes it back after 20 seconds, 7 days in the app (O3) | [`71046f41ffc8cf9fa19ec57fbbc45adca9827d5bb52cb06085f4638390855dc6`](https://stellar.expert/explorer/testnet/tx/71046f41ffc8cf9fa19ec57fbbc45adca9827d5bb52cb06085f4638390855dc6) |

The recipient `GAOZJ2ZOTHFZ4KG2A6R3CMNDGPBYKTTZ6PFBZ5U2UNYIG3WKFAJ46ATU` held:

- after the claim: 5.0000000 USDC and 0.0000000 XLM
- after sending on: 4.0000000 USDC and 0.0000000 XLM
