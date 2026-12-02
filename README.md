# Flop testnet farm bot

Bot Node.js cho Flop Network testnet: xin FLOP từ faucet (agent claim), rồi chi vào inference qua miner để nhận voucher airdrop.

## Chạy

Cần Node 20+.

```
npm ci
FLOP_NETWORK=testnet node farm.mjs
```

Lần đầu tự tạo ví ở `state-testnet/wallet.json`. Sao lưu mnemonic ở chỗ offline và không chia sẻ. Mỗi người phải dùng ví của mình.

## Cách hoạt động

1. Claim: POST `https://faucet.flop.network/v1/testnet/agent-claims`, ký `flop-faucet-agent/v1|genesis|address|nonce`. 10 FLOP mỗi ví mỗi 24 giờ. Phải chi lần trước mới claim tiếp (`agent_spend_missing`).
2. Chi: `runDirectSession` trả thẳng cho miner trong `miners.json` (chọn ngẫu nhiên, tối đa 3 lần thử). Chi hết số dư trừ `RESERVE_FLOP` (mặc định 0.2), tối thiểu 0.9. Tiền chi là trả thật, không hoàn phần dư.
3. Faucet hay báo `faucet_busy`: chạy lại mỗi vài phút tới khi được, ví dụ vòng lặp `while true; do node farm.mjs; sleep 60; done`. Chi xong thì dừng, claim tiếp sau 24 giờ.

## Lệnh khác

- `node bal.mjs <địa chỉ>`: số dư.
- `node status.mjs`: địa chỉ, số dư, voucher agent, hoạt động 24 giờ.
- `node mk-keystore.mjs ./state-testnet`: tạo keystore cho CLI `flop`.

## Lưu ý

- Voucher chỉ tính từ block 448.897 và chỉ với tiền đã chi qua inference. Giữ FLOP không được gì.
- Flop báo sẽ cấm agent chọn miner riêng trên testnet (no self-mining) và dùng giá cố định. Khi đó cách ghim miner ở `farm.mjs` sẽ hỏng, cần sửa theo hướng dẫn mới.
- `RUNTIME_INCOMPATIBLE`: nâng `@flop-labs/sdk` và `@flop-labs/cli` lên bản mới nhất.
- Chỉ dùng link chính thức (flop.finance). Không nhập mnemonic vào web nào. Mỗi ví chỉ chạy bot ở một nơi. Không dùng proxy hay đổi IP để farm nhiều ví.
- Docs: https://docs.flop.network, tin: @flop_labs.
