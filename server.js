/**
 * Hippo FinTech Wallet — a Third-Party Service Provider (TSP) that calls the simulated
 * banks' Open APIs and turns them into consumer workflows.
 *
 * Node standard library only, so `docker build` needs no network access.
 * Listens on $PORT (default 8080); the banks API base comes from $BANKS_API_URL.
 */

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.PORT || 8080);
const BANKS_API_URL = (process.env.BANKS_API_URL || 'http://localhost:8080').replace(/\/$/, '');
const PUBLIC_DIR = join(fileURLToPath(new URL('.', import.meta.url)), 'public');
const BANK_KEYS = ['s-hsbc', 's-scb', 's-dbs', 's-boc'];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
};

async function bankGet(path) {
  const response = await fetch(`${BANKS_API_URL}${path}`);
  if (!response.ok) throw new Error(`bank api ${path} returned ${response.status}`);
  return response.json();
}

async function bankPost(path, body) {
  const response = await fetch(`${BANKS_API_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || `bank api ${path} failed`);
  return payload;
}

/** Use case 1 — Phase 1: compare mortgage rates across all four banks in one view. */
async function compareMortgageRates() {
  const data = await bankGet('/products/mortgage-rates');
  return [...data.mortgage_rates].sort((a, b) => a.mortgage_rate - b.mortgage_rate);
}

/** Use case 2 — Phase 2: submit one pre-filled credit card application to every bank. */
async function applyForCreditCards(applicantName) {
  const results = await Promise.all(BANK_KEYS.map(async (bank) => {
    try {
      return await bankPost(`/banks/${bank}/applications/credit-card`, {
        applicant_name: applicantName,
      });
    } catch (error) {
      return { bank, status: 'rejected', error: String(error.message) };
    }
  }));
  return results;
}

/** Use case 3 — Phase 3: consolidated balances and transactions across all accounts. */
async function aggregateAccounts() {
  const accounts = await Promise.all(BANK_KEYS.map(async (bank) => {
    const [balance, history] = await Promise.all([
      bankGet(`/banks/${bank}/accounts/balance`),
      bankGet(`/banks/${bank}/accounts/transactions`),
    ]);
    return { ...balance, transactions: history.transactions };
  }));
  const total = accounts.reduce((sum, account) => sum + account.balance, 0);
  return { accounts, total_balance: Number(total.toFixed(2)) };
}

/**
 * Use case 4 — Phase 4: at the point of sale, pick the card carrying the best offer
 * for this merchant category and apply the discount automatically.
 */
async function posSmartDiscount(amount, merchantCategory) {
  const offers = await Promise.all(BANK_KEYS.map(async (bank) => {
    const card = await bankGet(`/banks/${bank}/products/credit-cards`);
    return { bank, ...card.merchant_offer, cashback_percent: card.cashback_percent };
  }));
  const eligible = offers.filter((offer) => offer.merchant_category === merchantCategory);
  const best = eligible.sort((a, b) => b.discount_percent - a.discount_percent)[0];
  if (!best) {
    return { selected_card: null, discount_percent: 0, payable: amount, original_amount: amount };
  }
  const payable = Number((amount * (1 - best.discount_percent / 100)).toFixed(2));
  return {
    selected_card: best.bank,
    discount_percent: best.discount_percent,
    original_amount: amount,
    payable,
    saved: Number((amount - payable).toFixed(2)),
  };
}

/** Use case 5 — Phase 3 & 4: ask the card issuer for an automated credit limit review. */
async function requestCreditLimitBoost(bank, requestedAmount) {
  return bankPost(`/banks/${bank}/accounts/credit-limit-review`, {
    requested_amount: requestedAmount,
  });
}

/** Use case 6 — Phase 4: split the bill with real-time FPS transfers from each payer. */
async function splitBill(totalAmount, payers) {
  const share = Number((totalAmount / payers.length).toFixed(2));
  const transfers = await Promise.all(payers.map(async (bank) => {
    try {
      const result = await bankPost(`/banks/${bank}/payments/fps`, {
        amount: share,
        payee: 'italian-restaurant',
      });
      return { bank, ...result };
    } catch (error) {
      return { bank, status: 'failed', error: String(error.message) };
    }
  }));
  return { share, transfers };
}

/** Use case 7 — Phase 3 & 4: convert reward points into cash credit to offset the bill. */
async function offsetWithPoints(bank, points) {
  const redemption = await bankPost(`/banks/${bank}/rewards/redeem`, { points });
  return redemption;
}

/** Use case 8 — Phase 4: round the bill up and route the spare change into a fund. */
async function roundUpInvestment(amount, bank, productCode) {
  const rounded = Math.ceil(amount / 10) * 10;
  const spareChange = Number((rounded - amount).toFixed(2));
  if (spareChange <= 0) return { spare_change: 0, order: null };
  const order = await bankPost(`/banks/${bank}/investments/orders`, {
    amount: spareChange,
    product_code: productCode,
  });
  return { spare_change: spareChange, order };
}

/** Merchant side — Phase 4 direct debit settlement with no card-network delay. */
async function settleMerchant(amount, merchant) {
  return bankPost('/merchant/settlement', { amount, merchant });
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return {};
  }
}

async function serveStatic(res, pathname) {
  const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  if (relative.includes('..')) return sendJson(res, 400, { error: 'bad_path' });
  try {
    const file = await readFile(join(PUBLIC_DIR, relative));
    res.writeHead(200, {
      'Content-Type': MIME[extname(relative)] || 'application/octet-stream',
      'Content-Length': file.length,
    });
    res.end(file);
  } catch {
    sendJson(res, 404, { error: 'not_found' });
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://localhost:${PORT}`);
  const path = url.pathname;

  try {
    if (path === '/health') return sendJson(res, 200, { status: 'ok' });

    if (req.method === 'GET' && path === '/api/rates') {
      return sendJson(res, 200, { rates: await compareMortgageRates() });
    }
    if (req.method === 'GET' && path === '/api/accounts') {
      return sendJson(res, 200, await aggregateAccounts());
    }
    if (req.method === 'POST' && path === '/api/applications') {
      const body = await readBody(req);
      const applications = await applyForCreditCards(body.applicant_name || 'Maria');
      return sendJson(res, 200, { applications });
    }
    if (req.method === 'POST' && path === '/api/pos/checkout') {
      const body = await readBody(req);
      return sendJson(res, 200, await posSmartDiscount(
        Number(body.amount || 0),
        body.merchant_category || 'fine_dining',
      ));
    }
    if (req.method === 'POST' && path === '/api/credit-limit') {
      const body = await readBody(req);
      return sendJson(res, 200, await requestCreditLimitBoost(
        body.bank || 's-dbs',
        Number(body.requested_amount || 0),
      ));
    }
    if (req.method === 'POST' && path === '/api/split-bill') {
      const body = await readBody(req);
      return sendJson(res, 200, await splitBill(
        Number(body.amount || 0),
        Array.isArray(body.payers) && body.payers.length ? body.payers : ['s-hsbc', 's-boc'],
      ));
    }
    if (req.method === 'POST' && path === '/api/points/offset') {
      const body = await readBody(req);
      return sendJson(res, 200, await offsetWithPoints(
        body.bank || 's-dbs',
        Number(body.points || 0),
      ));
    }
    if (req.method === 'POST' && path === '/api/roundup') {
      const body = await readBody(req);
      return sendJson(res, 200, await roundUpInvestment(
        Number(body.amount || 0),
        body.bank || 's-scb',
        body.product_code || 'SCB-MF-GLOBAL',
      ));
    }
    if (req.method === 'POST' && path === '/api/merchant/settle') {
      const body = await readBody(req);
      return sendJson(res, 200, await settleMerchant(
        Number(body.amount || 0),
        body.merchant || 'italian-restaurant',
      ));
    }

    if (req.method === 'GET') return serveStatic(res, path);
    return sendJson(res, 404, { error: 'not_found' });
  } catch (error) {
    sendJson(res, 502, { error: String(error.message) });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`hippo wallet listening on ${PORT}, banks api at ${BANKS_API_URL}`);
});
