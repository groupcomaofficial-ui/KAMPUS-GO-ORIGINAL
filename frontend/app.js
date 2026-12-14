const API_BASE = 'http://localhost:4000/api';
const DEMO_USER_ID = '11111111-1111-1111-1111-111111111111';

const FEATURES = [
  'Nebeng Ride', 'Nebeng Car', 'Food', 'Jastip/Nitip',
  'Kost & Laundry', 'Guru & Buku', 'Event Kampus', 'Pasar Murah',
  'Tagihan', 'Kirim Paket', 'Donasi', 'Angkat Pindah'
];

let currentSaldo = 150000;
let currentView = 'home';

async function syncWallet() {
  try {
    const res = await fetch(`${API_BASE}/wallet/${DEMO_USER_ID}`);
    if (res.ok) {
      const data = await res.json();
      currentSaldo = Number(data.balance);
    }
  } catch (_) {
    // Fallback offline saat backend belum dijalankan
  }
  render();
}

async function topUpCpay() {
  try {
    const res = await fetch(`${API_BASE}/wallet/topup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: DEMO_USER_ID, amount: 50000 })
    });
    if (res.ok) {
      const data = await res.json();
      currentSaldo = Number(data.balance);
      render();
      return;
    }
  } catch (_) {}
  currentSaldo += 50000;
  render();
}

function navigate(view) {
  currentView = view;
  render();
}

function render() {
  const root = document.getElementById('view-root');
  if (currentView === 'home') {
    root.innerHTML = `
      <div class="bg-[#009E14] text-white p-4 rounded-2xl">
        <h1 class="text-lg font-extrabold">KampusGo</h1>
        <p class="text-xs text-emerald-100">Frontend Terhubung ke Backend API</p>
      </div>
      <div class="cpay-card p-4 flex items-center justify-between">
        <div>
          <p class="text-xs font-bold text-sky-600">CPay</p>
          <p class="text-sm font-extrabold text-slate-900">Rp ${currentSaldo.toLocaleString('id-ID')}</p>
        </div>
        <button onclick="topUpCpay()" class="px-3 py-1.5 rounded-xl bg-sky-500 text-white text-xs font-bold">+ Top up</button>
      </div>
      <div class="grid grid-cols-3 gap-2.5">
        ${FEATURES.map(f => `
          <div class="bg-white p-3 rounded-2xl border border-slate-200 text-center text-xs font-bold text-slate-700">${f}</div>
        `).join('')}
      </div>
    `;
  } else {
    root.innerHTML = `
      <div class="bg-white p-5 rounded-2xl border border-slate-200">
        <h2 class="text-base font-bold text-slate-900 uppercase">${currentView}</h2>
        <p class="text-xs text-slate-500 mt-1">Mengambil data dari ${API_BASE}...</p>
      </div>
    `;
  }
}

syncWallet();
