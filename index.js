// index.js (CommonJS)
const express = require("express");
const cors = require("cors");
const { TonClient, Address, beginCell } = require("ton");

const app = express();
const port = 10000;

// === CONFIG ===
const TONCENTER_API_KEY = process.env.TONCENTER_API_KEY || "b447478aa9262a6df50f1e50ec97e9f6b4058b27d92466efa75fa3caa26296e1"; // добавь свой ключ
const TRF_MASTER = "kQDlNcgfkhEjC3On2d9oSxcGSc4sODkBKqfltQxd4YXapBJe"; // твой Jetton master (testnet)
const JETTON_DECIMALS = 9; // minter.ton.org обычно минтит с 9 знаками

// === CLIENT (TESTNET) ===
const client = new TonClient({
  endpoint: "https://testnet.toncenter.com/api/v2/jsonRPC",
  apiKey: TONCENTER_API_KEY || undefined
});

// ===== helpers =====
function formatUnits(bigint, decimals = 9) {
  // bigint -> строка с точкой, без использования Number (чтобы не ловить BigInt ошибки)
  const s = bigint.toString();
  if (decimals === 0) return s;
  if (s.length <= decimals) return "0." + s.padStart(decimals + 1, "0").slice(1);
  const i = s.length - decimals;
  return s.slice(0, i) + "." + s.slice(i);
}

function friendlyAll(addr) {
  if (!addr) return null;

  let a;
  try {
    if (typeof addr === "string") {
      a = Address.parseFriendly(addr).address; // ✅ тут используем parseFriendly
    } else if (addr.toFriendly) {
      a = addr; // уже Address
    } else if (addr.address) {
      a = Address.parseFriendly(addr.address).address;
    } else {
      throw new Error("Unsupported address format");
    }
  } catch (e) {
    console.error("⚠️ Ошибка в friendlyAll:", e.message, addr);
    return null;
  }

  return {
    mainnet_bounce: a.toFriendly({ testOnly: false, bounceable: true }),
    mainnet_nobounce: a.toFriendly({ testOnly: false, bounceable: false }),
    testnet_bounce: a.toFriendly({ testOnly: true, bounceable: true }),
    testnet_nobounce: a.toFriendly({ testOnly: true, bounceable: false })
  };
}


// ===== API =====
app.get("/balance/:address", async (req, res) => {
  try {
    const userAddr = Address.parse(req.params.address);

    // 1) Баланс TON
    const tonBalance = await client.getBalance(userAddr); // BigInt
    const ton = formatUnits(tonBalance, 9);

    // 2) Адрес jetton-кошелька и баланс TRF
    let jettonWalletAddr = null;
    let trfRaw = 0n;

    try {
      const result = await client.runMethod(
        Address.parse(TRF_MASTER),
        "get_wallet_address",
        [{ type: "slice", cell: beginCell().storeAddress(userAddr).endCell() }]
      );

      jettonWalletAddr = result.stack.readAddress();
      console.log("🔎 Jetton wallet (calc) =>", jettonWalletAddr.toString());

      // get_wallet_data: (balance, owner, master, wallet_code)
      const w = await client.runMethod(jettonWalletAddr, "get_wallet_data");
      trfRaw = w.stack.readBigNumber();
    } catch (e) {
      console.warn("⚠️ Не удалось получить jetton-кошелёк для:", userAddr.toString(), e.message || e);
    }

    const trf = formatUnits(trfRaw, JETTON_DECIMALS);

    res.json({
      user: {
        input: req.params.address,
        address: friendlyAll(userAddr)
      },
      jetton: {
        master: friendlyAll(Address.parse(TRF_MASTER)),
        wallet: jettonWalletAddr ? friendlyAll(jettonWalletAddr) : null
      },
      balances: {
        ton,             // строка, например "2.668097431"
        tonRaw: tonBalance.toString(),   // "сырые" нанотоны
        trf,             // строка в человеческом виде, с decimals
        trfRaw: trfRaw.toString()        // "сырые" нанодоли токена
      }
    });
  } catch (err) {
    console.error("❌ Ошибка /balance:", err);
    res.status(500).json({ error: "Failed to get balance" });
  }
});

app.listen(port, () => {
  console.log(`🚀 Backend запущен на http://localhost:${port}`);
  if (!TONCENTER_API_KEY) {
    console.log("ℹ️ Рекомендуется указать TONCENTER_API_KEY, иначе возможен лимит 429.");
  }
});
