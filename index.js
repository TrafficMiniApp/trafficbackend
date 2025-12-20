// index.js (CommonJS)
const express = require("express");
const cors = require("cors"); // Импорт CORS
const { TonClient, Address, beginCell } = require("ton");

const app = express();

// === КРИТИЧЕСКИ ВАЖНО: Используем порт от Render ===
const port = process.env.PORT || 10000;

// === ВАЖНО: Активируем CORS для фронтенда ===
app.use(cors()); // Разрешаем запросы с любого домена

// === CONFIG ===
// API-ключ лучше хранить в переменных окружения Render
const TONCENTER_API_KEY = process.env.TONCENTER_API_KEY || "b447478aa9262a6df50f1e50ec97e9f6b4058b27d92466efa75fa3caa26296e1";
const TRF_MASTER = "kQDlNcgfkhEjC3On2d9oSxcGSc4sODkBKqfltQxd4YXapBJe";
const JETTON_DECIMALS = 9;

// === CLIENT (TESTNET) ===
const client = new TonClient({
  endpoint: "https://testnet.toncenter.com/api/v2/jsonRPC",
  apiKey: TONCENTER_API_KEY || undefined
});

// ===== helpers =====
function formatUnits(bigint, decimals = 9) {
  const s = bigint.toString();
  if (decimals === 0) return s;
  if (s.length <= decimals) return "0." + s.padStart(decimals, "0");
  const i = s.length - decimals;
  return s.slice(0, i) + "." + s.slice(i);
}

function friendlyAll(addr) {
  if (!addr) return null;

  let a;
  try {
    if (typeof addr === "string") {
      a = Address.parseFriendly(addr).address;
    } else if (addr.toFriendly) {
      a = addr;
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
// Корневой маршрут для проверки работы сервера
app.get("/", (req, res) => {
  res.json({
    message: "TON TRF Balance API is running",
    endpoints: {
      getBalance: "GET /wallet/balance/:address",
      example: "GET /wallet/balance/EQD4... (testnet only)"
    }
  });
});

// ВАЖНО: Используем /wallet/balance для совместимости с фронтендом
app.get("/wallet/balance", async (req, res) => {
  try {
    const addressParam = req.query.address;
    
    if (!addressParam) {
      return res.status(400).json({ 
        error: "Address parameter is required", 
        example: "/wallet/balance?address=EQD..." 
      });
    }

    const userAddr = Address.parse(addressParam);

    // 1) Баланс TON
    const tonBalance = await client.getBalance(userAddr);
    const ton = formatUnits(tonBalance, 9);

    // 2) Баланс TRF
    let trfRaw = 0n;
    try {
      const result = await client.runMethod(
        Address.parse(TRF_MASTER),
        "get_wallet_address",
        [{ type: "slice", cell: beginCell().storeAddress(userAddr).endCell() }]
      );

      const jettonWalletAddr = result.stack.readAddress();

      const w = await client.runMethod(jettonWalletAddr, "get_wallet_data");
      trfRaw = w.stack.readBigNumber();
    } catch (e) {
      console.warn("⚠️ TRF balance not found for:", userAddr.toString(), e.message);
    }

    const trf = formatUnits(trfRaw, JETTON_DECIMALS);

    // Формат ответа, который ожидает фронтенд (упрощённый)
    res.json({
      result: parseFloat(trf), // Только число для фронтенда
      fullData: { // Расширенные данные для отладки
        tonBalance: ton,
        trfBalance: trf,
        address: userAddr.toString(),
        addressFormats: friendlyAll(userAddr)
      }
    });
  } catch (err) {
    console.error("❌ Ошибка /wallet/balance:", err.message);
    res.status(500).json({ 
      error: "Failed to get balance", 
      details: err.message 
    });
  }
});

// Старый маршрут для обратной совместимости
app.get("/balance/:address", async (req, res) => {
  try {
    const userAddr = Address.parse(req.params.address);
    const tonBalance = await client.getBalance(userAddr);
    const ton = formatUnits(tonBalance, 9);

    let trfRaw = 0n;
    try {
      const result = await client.runMethod(
        Address.parse(TRF_MASTER),
        "get_wallet_address",
        [{ type: "slice", cell: beginCell().storeAddress(userAddr).endCell() }]
      );
      const jettonWalletAddr = result.stack.readAddress();
      const w = await client.runMethod(jettonWalletAddr, "get_wallet_data");
      trfRaw = w.stack.readBigNumber();
    } catch (e) {
      console.warn("⚠️ TRF balance not found:", e.message);
    }

    const trf = formatUnits(trfRaw, JETTON_DECIMALS);

    res.json({
      result: parseFloat(trf),
      balances: { ton, trf }
    });
  } catch (err) {
    console.error("❌ Ошибка /balance:", err);
    res.status(500).json({ error: "Failed to get balance" });
  }
});

app.listen(port, () => {
  console.log(`🚀 Backend запущен на порту ${port}`); // Важно: без localhost
  
  if (!process.env.TONCENTER_API_KEY) {
    console.log("⚠️  ВНИМАНИЕ: Используется публичный API-ключ, возможны лимиты запросов");
    console.log("ℹ️  Добавьте TONCENTER_API_KEY в переменные окружения Render для стабильной работы");
  }
  
  console.log(`📡 Доступен по адресу: https://trafficbackend-vhqy.onrender.com`);
});
