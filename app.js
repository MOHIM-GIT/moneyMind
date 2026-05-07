// ================================================
// app.js — MoneyMind Personal Finance Tracker
// Full application logic: Auth, CRUD, Charts, PDF
// ================================================

"use strict";

// ── State ──────────────────────────────────────
let currentUser   = null;
let allTransactions = [];
let txnType       = "income";
let editTxnType   = "income";
let dashPieChart, dashBarChart, monthlyBarChart, categoryPieChart, splitDonutChart;

// ── Auth State Listener ─────────────────────────
auth.onAuthStateChanged(user => {
  if (user) {
    currentUser = user;
    const pin = localStorage.getItem("moneymind_pin");
    if (pin) {
      showScreen("pinScreen");
    } else {
      initApp();
    }
  } else {
    currentUser = null;
    showScreen("authScreen");
  }
});

function initApp() {
  showScreen("appScreen");
  // Set user info in sidebar
  const name  = currentUser.displayName || currentUser.email.split("@")[0];
  document.getElementById("userName").textContent  = name;
  document.getElementById("userEmail").textContent = currentUser.email;
  document.getElementById("userAvatar").textContent = name.charAt(0).toUpperCase();

  // PIN toggle state
  const pinEnabled = !!localStorage.getItem("moneymind_pin");
  document.getElementById("pinToggle").checked = pinEnabled;
  if (pinEnabled) document.getElementById("pinSetup").classList.remove("hidden");

  populateMonthFilter();
  subscribeTransactions();
}

// ── Screen helpers ──────────────────────────────
function showScreen(id) {
  ["authScreen","appScreen","pinScreen"].forEach(s => {
    const el = document.getElementById(s);
    if (el) el.classList.add("hidden");
  });
  const target = document.getElementById(id);
  if (target) target.classList.remove("hidden");
}

// ── Auth ────────────────────────────────────────
function switchTab(tab) {
  document.getElementById("loginForm").classList.toggle("hidden",  tab !== "login");
  document.getElementById("signupForm").classList.toggle("hidden", tab !== "signup");
  document.getElementById("loginTab").classList.toggle("active",   tab === "login");
  document.getElementById("signupTab").classList.toggle("active",  tab === "signup");
}

async function loginUser() {
  const email = document.getElementById("loginEmail").value.trim();
  const pass  = document.getElementById("loginPassword").value;
  const err   = document.getElementById("loginError");
  err.classList.add("hidden");
  if (!email || !pass) { showErr(err, "Please fill all fields."); return; }
  try {
    await auth.signInWithEmailAndPassword(email, pass);
  } catch(e) {
    showErr(err, friendlyAuthError(e.code));
  }
}

async function signupUser() {
  const name  = document.getElementById("signupName").value.trim();
  const email = document.getElementById("signupEmail").value.trim();
  const pass  = document.getElementById("signupPassword").value;
  const err   = document.getElementById("signupError");
  err.classList.add("hidden");
  if (!name || !email || !pass) { showErr(err, "Please fill all fields."); return; }
  if (pass.length < 6) { showErr(err, "Password must be at least 6 characters."); return; }
  try {
    const cred = await auth.createUserWithEmailAndPassword(email, pass);
    await cred.user.updateProfile({ displayName: name });
    // Create user doc
    await db.collection("users").doc(cred.user.uid).set({ name, email, createdAt: firebase.firestore.FieldValue.serverTimestamp() });
  } catch(e) {
    showErr(err, friendlyAuthError(e.code));
  }
}

async function logoutUser() {
  await auth.signOut();
  allTransactions = [];
  destroyCharts();
}

function friendlyAuthError(code) {
  const map = {
    "auth/user-not-found":      "No account found with this email.",
    "auth/wrong-password":      "Incorrect password.",
    "auth/email-already-in-use":"This email is already registered.",
    "auth/invalid-email":       "Invalid email address.",
    "auth/weak-password":       "Password is too weak.",
    "auth/too-many-requests":   "Too many attempts. Try again later.",
    "auth/invalid-credential":  "Invalid email or password."
  };
  return map[code] || "Something went wrong. Try again.";
}

// ── Navigation ───────────────────────────────────
function showPage(page) {
  document.querySelectorAll(".page").forEach(p => p.classList.remove("active"));
  document.querySelectorAll(".nav-link").forEach(l => l.classList.remove("active"));
  document.getElementById(page + "Page").classList.add("active");
  document.querySelectorAll(".nav-link").forEach(l => {
    if (l.getAttribute("onclick") && l.getAttribute("onclick").includes(page)) l.classList.add("active");
  });
  // Close sidebar on mobile
  document.getElementById("sidebar").classList.remove("open");
  document.getElementById("sidebarOverlay").classList.add("hidden");
  // Render charts when analytics page opens
  if (page === "analytics") setTimeout(renderAnalyticsCharts, 50);
}

function toggleSidebar() {
  const sb  = document.getElementById("sidebar");
  const ov  = document.getElementById("sidebarOverlay");
  const open = sb.classList.toggle("open");
  ov.classList.toggle("hidden", !open);
}

// ── Firestore: Real-time listener ───────────────
function subscribeTransactions() {
  db.collection("users").doc(currentUser.uid)
    .collection("transactions")
    .orderBy("timestamp", "desc")
    .onSnapshot(snapshot => {
      allTransactions = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      renderDashboard();
      renderTransactionList(allTransactions);
      renderFriendsPage();
    }, err => {
      console.error("Firestore error:", err);
    });
}

// ── Add Transaction ──────────────────────────────
function openAddModal() {
  document.getElementById("addModal").classList.remove("hidden");
  document.getElementById("txnDesc").value    = "";
  document.getElementById("txnAmount").value  = "";
  document.getElementById("txnFriend").value  = "";
  document.getElementById("txnCategory").value = "Parents";
  document.getElementById("txnDate").value    = todayStr();
  document.getElementById("txnError").classList.add("hidden");
  setType("income");
  toggleFriendField();
}

function closeModal() { document.getElementById("addModal").classList.add("hidden"); }
function closeModalOutside(e) { if (e.target.id === "addModal") closeModal(); }

function setType(type) {
  txnType = type;
  document.getElementById("incomeBtn").classList.toggle("active", type === "income");
  document.getElementById("expenseBtn").classList.toggle("active", type === "expense");
}

document.getElementById("txnCategory").addEventListener("change", toggleFriendField);
function toggleFriendField() {
  const cat = document.getElementById("txnCategory").value;
  document.getElementById("friendNameGroup").style.display = cat === "Friends" ? "block" : "none";
}

async function saveTransaction() {
  const desc   = document.getElementById("txnDesc").value.trim();
  const amount = parseFloat(document.getElementById("txnAmount").value);
  const cat    = document.getElementById("txnCategory").value;
  const friend = document.getElementById("txnFriend").value.trim();
  const date   = document.getElementById("txnDate").value;
  const err    = document.getElementById("txnError");
  err.classList.add("hidden");

  if (!desc)           { showErr(err, "Please enter a description."); return; }
  if (!amount || amount <= 0) { showErr(err, "Please enter a valid amount."); return; }
  if (!date)           { showErr(err, "Please select a date."); return; }
  if (cat === "Friends" && !friend) { showErr(err, "Please enter the friend's name."); return; }

  const btn = document.getElementById("saveTxnBtn");
  btn.textContent = "Saving..."; btn.disabled = true;

  try {
    await db.collection("users").doc(currentUser.uid)
      .collection("transactions").add({
        description: desc,
        amount,
        type:      txnType,
        category:  cat,
        friend:    cat === "Friends" ? friend : "",
        date,
        timestamp: firebase.firestore.Timestamp.fromDate(new Date(date + "T12:00:00"))
      });
    closeModal();
    showToast("Transaction added!", "success");
  } catch(e) {
    showErr(err, "Failed to save. Try again.");
  } finally {
    btn.textContent = "Save"; btn.disabled = false;
  }
}

// ── Edit Transaction ─────────────────────────────
function openEditModal(txnId) {
  const txn = allTransactions.find(t => t.id === txnId);
  if (!txn) return;
  editTxnType = txn.type;
  document.getElementById("editTxnId").value   = txnId;
  document.getElementById("editDesc").value    = txn.description;
  document.getElementById("editAmount").value  = txn.amount;
  document.getElementById("editCategory").value = txn.category;
  document.getElementById("editFriend").value  = txn.friend || "";
  document.getElementById("editDate").value    = txn.date || "";
  document.getElementById("editError").classList.add("hidden");
  document.getElementById("editIncomeBtn").classList.toggle("active", txn.type === "income");
  document.getElementById("editExpenseBtn").classList.toggle("active", txn.type === "expense");
  const cat = txn.category;
  document.getElementById("editFriendGroup").style.display = cat === "Friends" ? "block" : "none";
  document.getElementById("editModal").classList.remove("hidden");
}

document.getElementById("editCategory").addEventListener("change", () => {
  const cat = document.getElementById("editCategory").value;
  document.getElementById("editFriendGroup").style.display = cat === "Friends" ? "block" : "none";
});

function setEditType(type) {
  editTxnType = type;
  document.getElementById("editIncomeBtn").classList.toggle("active",  type === "income");
  document.getElementById("editExpenseBtn").classList.toggle("active", type === "expense");
}
function closeEditModal() { document.getElementById("editModal").classList.add("hidden"); }
function closeEditModalOutside(e) { if (e.target.id === "editModal") closeEditModal(); }

async function updateTransaction() {
  const id     = document.getElementById("editTxnId").value;
  const desc   = document.getElementById("editDesc").value.trim();
  const amount = parseFloat(document.getElementById("editAmount").value);
  const cat    = document.getElementById("editCategory").value;
  const friend = document.getElementById("editFriend").value.trim();
  const date   = document.getElementById("editDate").value;
  const err    = document.getElementById("editError");
  err.classList.add("hidden");

  if (!desc || !amount || amount <= 0 || !date) { showErr(err, "Please fill all fields correctly."); return; }
  if (cat === "Friends" && !friend) { showErr(err, "Please enter the friend's name."); return; }

  try {
    await db.collection("users").doc(currentUser.uid)
      .collection("transactions").doc(id).update({
        description: desc,
        amount,
        type:      editTxnType,
        category:  cat,
        friend:    cat === "Friends" ? friend : "",
        date,
        timestamp: firebase.firestore.Timestamp.fromDate(new Date(date + "T12:00:00"))
      });
    closeEditModal();
    showToast("Transaction updated!", "success");
  } catch(e) {
    showErr(err, "Failed to update.");
  }
}

// ── Delete Transaction ───────────────────────────
async function deleteTransaction(txnId) {
  if (!confirm("Delete this transaction? This cannot be undone.")) return;
  try {
    await db.collection("users").doc(currentUser.uid)
      .collection("transactions").doc(txnId).delete();
    showToast("Transaction deleted.", "success");
  } catch(e) {
    showToast("Failed to delete.", "error");
  }
}

// ── Dashboard ────────────────────────────────────
function renderDashboard() {
  const income  = allTransactions.filter(t => t.type === "income").reduce((s,t) => s + t.amount, 0);
  const expense = allTransactions.filter(t => t.type === "expense").reduce((s,t) => s + t.amount, 0);
  const balance = income - expense;
  const friends = new Set(allTransactions.filter(t => t.category === "Friends" && t.friend).map(t => t.friend));

  document.getElementById("statBalance").textContent  = formatINR(balance);
  document.getElementById("statIncome").textContent   = formatINR(income);
  document.getElementById("statExpense").textContent  = formatINR(expense);
  document.getElementById("statFriends").textContent  = friends.size;

  renderRecentTransactions();
  renderDashboardCharts(income, expense);
}

function renderRecentTransactions() {
  const cont = document.getElementById("recentTransactions");
  const recent = allTransactions.slice(0, 5);
  if (!recent.length) { cont.innerHTML = '<div class="empty-state">No transactions yet. Add one!</div>'; return; }
  cont.innerHTML = recent.map(t => txnHTML(t)).join("");
}

function renderDashboardCharts(income, expense) {
  // Pie chart
  const pieCtx = document.getElementById("dashPieChart").getContext("2d");
  if (dashPieChart) dashPieChart.destroy();
  dashPieChart = new Chart(pieCtx, {
    type: "doughnut",
    data: {
      labels: ["Income", "Expense"],
      datasets: [{ data: [income || 0, expense || 0], backgroundColor: ["#00c471","#ff3b5c"], borderWidth: 0, hoverOffset: 6 }]
    },
    options: { plugins: { legend: { labels: { color: "#999", font: { size: 11 } } } }, cutout: "65%", maintainAspectRatio: false }
  });

  // Bar chart — last 6 months
  const months = last6Months();
  const incByMonth  = months.map(m => monthSum(m, "income"));
  const expByMonth  = months.map(m => monthSum(m, "expense"));
  const barCtx = document.getElementById("dashBarChart").getContext("2d");
  if (dashBarChart) dashBarChart.destroy();
  dashBarChart = new Chart(barCtx, {
    type: "bar",
    data: {
      labels: months.map(m => m.label),
      datasets: [
        { label: "Income",  data: incByMonth,  backgroundColor: "#00c471aa", borderRadius: 4 },
        { label: "Expense", data: expByMonth, backgroundColor: "#ff3b5caa", borderRadius: 4 }
      ]
    },
    options: {
      plugins: { legend: { labels: { color: "#999", font: { size: 10 } } } },
      scales: {
        x: { ticks: { color: "#666", font: { size: 10 } }, grid: { color: "#1a1a1a" } },
        y: { ticks: { color: "#666", font: { size: 10 }, callback: v => "₹" + v }, grid: { color: "#1a1a1a" } }
      },
      maintainAspectRatio: false
    }
  });
}

// ── Transaction List ─────────────────────────────
function renderTransactionList(txns) {
  const cont = document.getElementById("transactionList");
  if (!txns.length) { cont.innerHTML = '<div class="empty-state">No transactions found.</div>'; return; }
  cont.innerHTML = txns.map(t => txnHTML(t, true)).join("");
}

function txnHTML(t, showActions = false) {
  const icon   = t.type === "income" ? "↑" : "↓";
  const sign   = t.type === "income" ? "+" : "−";
  const date   = t.date ? formatDate(t.date) : "";
  const friend = t.friend ? ` · ${t.friend}` : "";
  return `
    <div class="txn-item">
      <div class="txn-icon ${t.type}">${icon}</div>
      <div class="txn-body">
        <div class="txn-desc">${escHtml(t.description)}<span class="cat-badge">${t.category}</span></div>
        <div class="txn-meta">${date}${friend}</div>
      </div>
      <div class="txn-amount ${t.type}">${sign}${formatINR(t.amount)}</div>
      ${showActions ? `
      <div class="txn-actions">
        <button class="txn-btn" onclick="openEditModal('${t.id}')">✏️</button>
        <button class="txn-btn delete" onclick="deleteTransaction('${t.id}')">🗑</button>
      </div>` : ""}
    </div>`;
}

// ── Filters ───────────────────────────────────────
function populateMonthFilter() {
  const sel = document.getElementById("filterMonth");
  const months = last12Months();
  sel.innerHTML = '<option value="">All Months</option>' +
    months.map(m => `<option value="${m.key}">${m.label}</option>`).join("");
}

function filterTransactions() {
  const search = document.getElementById("searchInput").value.toLowerCase();
  const month  = document.getElementById("filterMonth").value;
  const type   = document.getElementById("filterType").value;
  const cat    = document.getElementById("filterCategory").value;
  const filtered = allTransactions.filter(t => {
    const matchSearch = !search || t.description.toLowerCase().includes(search) || (t.friend || "").toLowerCase().includes(search);
    const matchMonth  = !month  || (t.date && t.date.startsWith(month));
    const matchType   = !type   || t.type === type;
    const matchCat    = !cat    || t.category === cat;
    return matchSearch && matchMonth && matchType && matchCat;
  });
  renderTransactionList(filtered);
}

// ── Friends Page ─────────────────────────────────
function renderFriendsPage() {
  const friendTxns = allTransactions.filter(t => t.category === "Friends" && t.friend);
  const friendMap  = {};
  friendTxns.forEach(t => {
    const name = t.friend.trim();
    if (!friendMap[name]) friendMap[name] = { income: 0, expense: 0, txns: [] };
    friendMap[name][t.type] += t.amount;
    friendMap[name].txns.push(t);
  });

  let totalOwedMe = 0, totalIOwe = 0;
  const cards = Object.entries(friendMap).map(([name, data]) => {
    const net = data.income - data.expense;
    if (net > 0) totalOwedMe += net;
    else         totalIOwe   += Math.abs(net);
    const netClass = net >= 0 ? "positive" : "negative";
    const netLabel = net > 0 ? `owes you ${formatINR(net)}` : net < 0 ? `you owe ${formatINR(Math.abs(net))}` : "settled";
    const rows = data.txns.slice(0,5).map(t => `
      <div class="friend-txn-row">
        <span>${escHtml(t.description)}</span>
        <span class="${t.type === "income" ? "income" : "expense"}" style="color:${t.type==="income"?"var(--green)":"var(--red)"}">
          ${t.type==="income"?"+":"−"}${formatINR(t.amount)}
        </span>
      </div>`).join("");
    return `
      <div class="friend-card">
        <div class="friend-card-header">
          <span class="friend-name">👤 ${escHtml(name)}</span>
          <span class="friend-net ${netClass}">${netLabel}</span>
        </div>
        <div class="friend-transactions">${rows}</div>
      </div>`;
  });

  document.getElementById("totalOwedMe").textContent = formatINR(totalOwedMe);
  document.getElementById("totalIOwe").textContent   = formatINR(totalIOwe);
  const cont = document.getElementById("friendList");
  cont.innerHTML = cards.length ? cards.join("") : '<div class="empty-state">No friend transactions yet. Add one with category "Friends".</div>';
}

// ── Analytics Charts ─────────────────────────────
function renderAnalyticsCharts() {
  const months     = last6Months();
  const incByMonth = months.map(m => monthSum(m, "income"));
  const expByMonth = months.map(m => monthSum(m, "expense"));

  // Monthly bar
  const mbCtx = document.getElementById("monthlyBarChart").getContext("2d");
  if (monthlyBarChart) monthlyBarChart.destroy();
  monthlyBarChart = new Chart(mbCtx, {
    type: "bar",
    data: {
      labels: months.map(m => m.label),
      datasets: [
        { label: "Income",  data: incByMonth, backgroundColor: "#00c47199", borderRadius: 6 },
        { label: "Expense", data: expByMonth, backgroundColor: "#ff3b5c99", borderRadius: 6 }
      ]
    },
    options: {
      plugins: { legend: { labels: { color: "#aaa" } } },
      scales: {
        x: { ticks: { color: "#666" }, grid: { color: "#1c1c1c" } },
        y: { ticks: { color: "#666", callback: v => "₹" + v }, grid: { color: "#1c1c1c" } }
      },
      maintainAspectRatio: false
    }
  });

  // Category pie
  const catMap = {};
  allTransactions.filter(t => t.type === "expense").forEach(t => {
    catMap[t.category] = (catMap[t.category] || 0) + t.amount;
  });
  const catColors = ["#ff6b00","#ff3b5c","#7b6dff","#00c471","#f7c948","#00b4d8","#e040fb"];
  const cpCtx = document.getElementById("categoryPieChart").getContext("2d");
  if (categoryPieChart) categoryPieChart.destroy();
  categoryPieChart = new Chart(cpCtx, {
    type: "pie",
    data: {
      labels: Object.keys(catMap),
      datasets: [{ data: Object.values(catMap), backgroundColor: catColors.slice(0, Object.keys(catMap).length), borderWidth: 0 }]
    },
    options: {
      plugins: { legend: { labels: { color: "#aaa", font: { size: 11 } } } },
      maintainAspectRatio: false
    }
  });

  // Split donut
  const totalInc = allTransactions.filter(t => t.type==="income").reduce((s,t) => s+t.amount, 0);
  const totalExp = allTransactions.filter(t => t.type==="expense").reduce((s,t) => s+t.amount, 0);
  const sdCtx = document.getElementById("splitDonutChart").getContext("2d");
  if (splitDonutChart) splitDonutChart.destroy();
  splitDonutChart = new Chart(sdCtx, {
    type: "doughnut",
    data: {
      labels: ["Income","Expense"],
      datasets: [{ data: [totalInc, totalExp], backgroundColor: ["#00c471","#ff3b5c"], borderWidth: 0, hoverOffset: 8 }]
    },
    options: {
      cutout: "70%",
      plugins: { legend: { labels: { color: "#aaa", font: { size: 11 } } } },
      maintainAspectRatio: false
    }
  });
}

function destroyCharts() {
  [dashPieChart, dashBarChart, monthlyBarChart, categoryPieChart, splitDonutChart].forEach(c => { if (c) c.destroy(); });
  dashPieChart = dashBarChart = monthlyBarChart = categoryPieChart = splitDonutChart = null;
}

// ── PDF Download ─────────────────────────────────
function downloadPDF() {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  let y = 20;

  // Header
  doc.setFillColor(255, 107, 0);
  doc.rect(0, 0, W, 30, "F");
  doc.setFontSize(20); doc.setTextColor(255,255,255); doc.setFont("helvetica","bold");
  doc.text("MoneyMind — Finance Report", W/2, 18, { align: "center" });
  doc.setFontSize(9); doc.setFont("helvetica","normal");
  doc.text("Generated: " + new Date().toLocaleString("en-IN"), W/2, 26, { align: "center" });
  y = 40;

  // Summary
  const income  = allTransactions.filter(t=>t.type==="income").reduce((s,t)=>s+t.amount,0);
  const expense = allTransactions.filter(t=>t.type==="expense").reduce((s,t)=>s+t.amount,0);
  const balance = income - expense;

  doc.setFillColor(20,20,20); doc.rect(10, y, W-20, 30, "F");
  doc.setFontSize(10); doc.setTextColor(150,150,150); doc.setFont("helvetica","normal");
  doc.text("Total Income",  20, y+10);
  doc.text("Total Expense", W/2-15, y+10);
  doc.text("Net Balance",   W-60, y+10);
  doc.setFontSize(14); doc.setFont("helvetica","bold");
  doc.setTextColor(0,196,113);  doc.text("Rs." + income.toFixed(2),  20, y+22);
  doc.setTextColor(255,59,92);  doc.text("Rs." + expense.toFixed(2), W/2-15, y+22);
  doc.setTextColor(255,107,0);  doc.text("Rs." + balance.toFixed(2), W-60, y+22);
  y += 40;

  // Transactions table header
  doc.setFontSize(11); doc.setFont("helvetica","bold"); doc.setTextColor(255,255,255);
  doc.setFillColor(40,40,40); doc.rect(10, y, W-20, 8, "F");
  doc.text("Date",        14, y+5.5);
  doc.text("Description", 40, y+5.5);
  doc.text("Category",   115, y+5.5);
  doc.text("Type",       148, y+5.5);
  doc.text("Amount",     170, y+5.5);
  y += 12;

  doc.setFontSize(9); doc.setFont("helvetica","normal");
  allTransactions.forEach((t, i) => {
    if (y > 270) { doc.addPage(); y = 20; }
    if (i % 2 === 0) { doc.setFillColor(18,18,18); doc.rect(10, y-4, W-20, 8, "F"); }
    doc.setTextColor(180,180,180); doc.text(t.date || "", 14, y+1);
    const descTrunc = (t.description || "").substring(0,38);
    doc.text(descTrunc, 40, y+1);
    doc.text(t.category || "", 115, y+1);
    if (t.type === "income") { doc.setTextColor(0,196,113); doc.text("Income", 148, y+1); }
    else                     { doc.setTextColor(255,59,92);  doc.text("Expense", 148, y+1); }
    doc.setTextColor(220,220,220);
    const sign = t.type === "income" ? "+" : "-";
    doc.text(sign + "Rs." + (t.amount||0).toFixed(2), 170, y+1);
    y += 8;
  });

  // Footer
  doc.setFontSize(8); doc.setTextColor(100,100,100); doc.setFont("helvetica","italic");
  doc.text("MoneyMind — Personal Finance Tracker", W/2, 290, { align: "center" });

  const month = new Date().toLocaleString("en-IN",{month:"long",year:"numeric"}).replace(" ","-");
  doc.save(`MoneyMind-Report-${month}.pdf`);
  showToast("PDF downloaded!", "success");
}

// ── PIN Lock ─────────────────────────────────────
let pinBuffer = "";

function pinInput(digit) {
  if (pinBuffer.length >= 4) return;
  pinBuffer += digit;
  updatePinDots();
}

function pinClear() {
  pinBuffer = pinBuffer.slice(0, -1);
  updatePinDots();
  document.getElementById("pinError").classList.add("hidden");
}

function updatePinDots() {
  const dots = document.querySelectorAll("#pinDots span");
  dots.forEach((d, i) => d.classList.toggle("filled", i < pinBuffer.length));
}

function pinSubmit() {
  const saved = localStorage.getItem("moneymind_pin");
  if (pinBuffer === saved) {
    initApp();
    document.getElementById("pinScreen").classList.add("hidden");
  } else {
    document.getElementById("pinError").classList.remove("hidden");
    pinBuffer = "";
    updatePinDots();
  }
}

function togglePin() {
  const enabled = document.getElementById("pinToggle").checked;
  document.getElementById("pinSetup").classList.toggle("hidden", !enabled);
  if (!enabled) { localStorage.removeItem("moneymind_pin"); showToast("PIN lock disabled."); }
}

function savePin() {
  const pin = document.getElementById("newPin").value.trim();
  if (!/^\d{4}$/.test(pin)) { showToast("Enter exactly 4 digits.", "error"); return; }
  localStorage.setItem("moneymind_pin", pin);
  showToast("PIN saved successfully!", "success");
}

function removePin() {
  localStorage.removeItem("moneymind_pin");
  document.getElementById("newPin").value = "";
  document.getElementById("pinToggle").checked = false;
  document.getElementById("pinSetup").classList.add("hidden");
  showToast("PIN removed.", "success");
}

// ── Clear all data ────────────────────────────────
async function clearAllData() {
  if (!confirm("Delete ALL transactions? This cannot be undone.")) return;
  try {
    const snap = await db.collection("users").doc(currentUser.uid).collection("transactions").get();
    const batch = db.batch();
    snap.docs.forEach(doc => batch.delete(doc.ref));
    await batch.commit();
    showToast("All data cleared.", "success");
  } catch(e) {
    showToast("Failed to clear data.", "error");
  }
}

// ── Helpers ───────────────────────────────────────
function formatINR(amount) {
  return "₹" + (amount || 0).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

function formatDate(str) {
  if (!str) return "";
  const [y,m,d] = str.split("-");
  const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  return `${parseInt(d)} ${months[parseInt(m)-1]} ${y}`;
}

function todayStr() {
  const d = new Date();
  return d.toISOString().split("T")[0];
}

function last6Months() {
  const months = []; const now = new Date();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key   = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}`;
    const label = d.toLocaleString("en-IN",{month:"short"});
    months.push({ key, label });
  }
  return months;
}

function last12Months() {
  const months = []; const now = new Date();
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key   = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}`;
    const label = d.toLocaleString("en-IN",{month:"long",year:"numeric"});
    months.push({ key, label });
  }
  return months;
}

function monthSum(monthObj, type) {
  return allTransactions
    .filter(t => t.type === type && t.date && t.date.startsWith(monthObj.key))
    .reduce((s,t) => s + t.amount, 0);
}

function showErr(el, msg) { el.textContent = msg; el.classList.remove("hidden"); }

let toastTimer;
function showToast(msg, type = "") {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.className = "toast" + (type ? " " + type : "");
  t.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add("hidden"), 3000);
}

function escHtml(str) {
  return String(str).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
}
