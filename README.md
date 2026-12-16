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

1. Claim: POST `https://faucet.flop.network/v1/testnet/agent-claims`, ký `flop-faucet-agent/v1|genesis|address|nonce`. Lần đầu được 1 FLOP. Sau đó mỗi lần claim được **gấp 2 số FLOP đã chi thành công** kể từ lần claim trước (tối thiểu 0.425), tối đa **1000 FLOP mỗi 24 giờ** (tính lùi 24 giờ từ hiện tại). Chưa chi thì không claim tiếp được (`agent_spend_missing`).
2. Chi: `runDirectSession` trả thẳng cho miner trong `miners.json` (chọn ngẫu nhiên, tối đa 3 lần thử). Chi hết số dư trừ `RESERVE_FLOP` (mặc định 0.2), tối thiểu 0.9. Tiền chi là trả thật, không hoàn phần dư.
3. Phí mạng: vẫn chi khi phí đang cao, miễn hệ số phí từ 100x trở xuống (đổi bằng `MAX_FEE_MULT`). Trên 100x thì bỏ qua lượt đó.
4. Chạy lặp liên tục: `while true; do node farm.mjs; sleep 60; done`. Mỗi vòng claim rồi chi hết, chi xong lại claim tiếp. Faucet báo `faucet_busy` thì vòng sau thử lại.

**Chi càng nhiều, faucet cấp càng nhiều**: chi 50 FLOP thành công thì lần sau được 100 FLOP, cho tới trần 1000 FLOP mỗi 24 giờ. Chỉ phiên chốt sổ (settle) thành công mới được tính. Voucher tính theo tiền đã chi qua inference, thực tế khoảng 0.9 voucher cho mỗi FLOP sau khi trừ phí.

Xem số liệu chính thức đang áp dụng: https://faucet.flop.network/limits

## Chọn miner

- Danh sách: `miners.json` (có sẵn) cộng `miners-auto.json`. Chạy `node refresh-miners.mjs` mỗi ngày một lần để thêm miner mới được gateway của Flop chấp nhận (lấy từ issue flop-labs/network#1884).
- Thứ tự thử: miner từng chốt sổ thành công trước, miner chưa thử sau, miner từng không phản hồi xếp cuối. Cùng hạng thì chọn ngẫu nhiên, mỗi nhà vận hành chỉ thử 1 miner mỗi lượt.
- Trước khi chi, hỏi `/session/offer` của miner: 200 là đang nhận phiên (bỏ qua nếu cọc tối thiểu của nó cao hơn số định chi), 503 là đầy hoặc ngừng nên bỏ qua.

## RPC

- Thử lần lượt: `wss://testnet.flop.network` (chính thức), rồi `wss://flop-testnet-rpc.publicnode.com`, `wss://flop-testnet-rpc.rubynodes.io` (RPC cộng đồng, nguồn: flop-labs/network#2642).
- Mỗi RPC phải trả đúng genesis hash của testnet (`0x918abd58...d800`) và không chậm quá 2 phút, nếu không thì chuyển RPC khác.
- Đổi danh sách: `FLOP_RPC=wss://a,wss://b node farm.mjs`.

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
