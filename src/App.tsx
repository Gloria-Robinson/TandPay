import { useState } from 'react';

const initialTransactions = [
  { title: 'Demo deposit', date: 'Today · 10:42 AM', amount: '+$3.85', status: 'Confirmed', mark: '↗' },
  { title: 'Demo deposit', date: 'Yesterday · 4:18 PM', amount: '+$7.70', status: 'Confirmed', mark: '↗' },
  { title: 'Demo deposit', date: 'Nov 24 · 9:06 AM', amount: '+$1.92', status: 'Confirmed', mark: '↗' },
];

export default function App() {
  const [amount, setAmount] = useState('10,000');
  const [notice, setNotice] = useState('');
  const numericAmount = Number(amount.replaceAll(',', '')) || 0;
  const usdEstimate = numericAmount / 2600;

  function simulateConfirmation() {
    setNotice(`Demo only: TZS ${numericAmount.toLocaleString()} request queued for simulated provider confirmation. No real payment was made.`);
  }

  return (
    <main className="shell">
      <aside className="sidebar">
        <a className="brand" href="#home" aria-label="Paylo home"><span className="brand-mark">p</span> paylo<span className="brand-dot">.</span></a>
        <div className="nav-label">WORKSPACE</div>
        <nav aria-label="Main navigation">
          <a className="nav-item active" href="#overview"><span>⌂</span> Overview</a>
          <a className="nav-item" href="#activity"><span>↔</span> Transactions</a>
          <a className="nav-item" href="#deposit"><span>＋</span> Add money</a>
        </nav>
        <div className="sidebar-bottom"><div className="help-icon">?</div><div><strong>Need a hand?</strong><small>We’re here to help</small></div><span className="chevron">›</span></div>
      </aside>

      <section className="content" id="overview">
        <header className="topbar"><div><span className="breadcrumb">Workspace</span><span className="slash">/</span><strong>Overview</strong></div><div className="profile"><button className="icon-button" aria-label="Notifications">♧<i /></button><span className="avatar">AM</span><div className="profile-name"><strong>Amina Mwinyi</strong><small>Personal account</small></div><span className="chevron">⌄</span></div></header>

        <div className="page-wrap">
          <section className="welcome"><div><div className="eyebrow"><span className="live-dot" /> YOUR MONEY, AT A GLANCE</div><h1>Habari, Amina <span className="wave">✳</span></h1><p>Here’s what’s happening with your money today.</p></div><button className="date-pill">◷ &nbsp; Last 30 days <span>⌄</span></button></section>

          <section className="summary-grid" aria-label="Account summary">
            <article className="balance-card"><div className="card-top"><span>AVAILABLE BALANCE</span><span className="balance-icon">↗</span></div><div className="balance">$<span>24</span><small>.68</small></div><div className="balance-caption"><span className="balance-dot" /> Internal USD ledger credit <span className="info">i</span></div><div className="balance-footer"><span>≈ TZS 64,168</span><span>Rate: 1 USD = 2,600 TZS</span></div></article>
            <article className="stat-card"><div className="stat-head"><span>TOTAL DEPOSITED</span><span className="stat-icon green">↓</span></div><div className="stat-number">$86.47</div><div className="stat-foot"><span className="trend">↗ 12.8%</span><span>vs. last month</span></div><div className="sparkline"><svg viewBox="0 0 180 44" preserveAspectRatio="none"><path d="M0 35 C14 34 16 25 29 28 S48 37 59 23 S76 26 88 18 S108 22 119 14 S135 19 146 9 S163 14 180 3" /></svg></div></article>
            <article className="stat-card"><div className="stat-head"><span>TRANSACTIONS</span><span className="stat-icon lilac">⇄</span></div><div className="stat-number">12</div><div className="stat-foot"><span className="subtle">Across all time</span></div><div className="transaction-bars"><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /></div></article>
          </section>

          <section className="lower-grid">
            <article className="panel activity" id="activity"><div className="panel-heading"><div><h2>Recent activity</h2><p>Your latest money movements</p></div><a href="#activity">View all <span>→</span></a></div><div className="transaction-list">{initialTransactions.map((tx) => <div className="transaction" key={tx.date}><div className="tx-mark">{tx.mark}</div><div className="tx-copy"><strong>{tx.title}</strong><small>{tx.date}</small></div><span className="status"><i />{tx.status}</span><strong className="tx-amount">{tx.amount}</strong></div>)}</div></article>
            <article className="panel deposit" id="deposit"><div className="panel-heading"><div><h2>Quick deposit</h2><p>Add money to your Paylo balance</p></div><span className="deposit-icon">＋</span></div><label htmlFor="deposit-amount">AMOUNT TO DEPOSIT</label><div className="amount-input"><span>TZS</span><input id="deposit-amount" inputMode="numeric" value={amount} onChange={(event) => setAmount(event.target.value)} /><span className="flag">🇹🇿</span></div><div className="conversion"><span>Estimated ledger credit</span><strong>${usdEstimate.toFixed(2)} USD</strong></div><button className="deposit-button" onClick={simulateConfirmation}>Continue to payment <span>→</span></button>{notice && <p className="notice" role="status">{notice}</p>}<p className="rate-note"><span>i</span> Demo rate: 1 USD = 2,600 TZS · No fee shown</p></article>
          </section>

          <footer className="demo-note"><span>✳</span><div><strong>Paylo demo environment</strong><p>Balances and transactions shown are sample data. Ledger credits are internal demo records, not USDC, and no funds have been converted or settled on-chain.</p></div><a href="https://example.invalid" onClick={(event) => event.preventDefault()}>About this demo ↗</a></footer>
        </div>
      </section>
    </main>
  );
}
