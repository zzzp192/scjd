// API Base URL (default to same host, or fallback to localhost if loaded via file protocol)
const API_BASE = window.location.protocol === "file:" ? "http://127.0.0.1:8000" : "";

// Global caches
let ordersCache = [];
let logsCache = [];
let metadataCache = [];
let activeTab = "dashboard";

// Chart instances
let processChartInstance = null;
let personnelChartInstance = null;

// Helper functions for Chart.js adaptation to theme
const getGridColor = () => document.body.classList.contains("light-theme") ? "rgba(0,0,0,0.06)" : "rgba(255,255,255,0.03)";
const getTextColor = () => document.body.classList.contains("light-theme") ? "#475569" : "#9ca3af";
const getBarBgColor = () => document.body.classList.contains("light-theme") ? "rgba(15, 23, 42, 0.08)" : "rgba(255, 255, 255, 0.12)";
const getBarBorderColor = () => document.body.classList.contains("light-theme") ? "rgba(15, 23, 42, 0.35)" : "rgba(255, 255, 255, 0.35)";

// Initialize app on load
window.addEventListener("DOMContentLoaded", () => {
    // Apply saved theme
    const savedTheme = localStorage.getItem("theme") || "dark";
    const btn = document.getElementById("theme-toggle");
    if (savedTheme === "light") {
        document.body.classList.add("light-theme");
        if (btn) btn.textContent = "☀️";
    } else {
        document.body.classList.remove("light-theme");
        if (btn) btn.textContent = "🌙";
    }
    startClock();
    initApp();
    window.addEventListener("scroll", handleGanttHeaderSticky);
});

// Auto scroll screen switcher
let autoScrollInterval = null;
function toggleAutoScroll() {
    const btn = document.getElementById("scroll-toggle");
    if (autoScrollInterval) {
        clearInterval(autoScrollInterval);
        autoScrollInterval = null;
        if (btn) {
            btn.style.background = "";
            btn.style.borderColor = "";
        }
        showToast("自动滚屏已关闭");
        if (document.fullscreenElement) {
            document.exitFullscreen().catch(err => console.log(err));
        }
    } else {
        showToast("自动滚屏已开启，每5秒向下滚动一屏");
        if (btn) {
            btn.style.background = "var(--primary-glow)";
            btn.style.borderColor = "var(--primary)";
        }
        
        // Request browser fullscreen
        document.documentElement.requestFullscreen().catch(err => {
            console.log("全屏请求被阻止，请确保有用户交互:", err);
        });

        autoScrollInterval = setInterval(() => {
            const scrollHeight = document.documentElement.scrollHeight || document.body.scrollHeight;
            const clientHeight = document.documentElement.clientHeight;
            const scrollTop = window.scrollY || document.documentElement.scrollTop;

            if (scrollTop + clientHeight >= scrollHeight - 20) {
                window.scrollTo({ top: 0, behavior: 'smooth' });
            } else {
                window.scrollBy({ top: clientHeight * 0.85, behavior: 'smooth' });
            }
        }, 5000);
    }
}

// Fullscreen event listener
document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement && autoScrollInterval) {
        toggleAutoScroll();
    }
});

// Theme toggle action
function toggleTheme() {
    const body = document.body;
    const btn = document.getElementById("theme-toggle");
    if (body.classList.contains("light-theme")) {
        body.classList.remove("light-theme");
        if (btn) btn.textContent = "🌙";
        localStorage.setItem("theme", "dark");
    } else {
        body.classList.add("light-theme");
        if (btn) btn.textContent = "☀️";
        localStorage.setItem("theme", "light");
    }
    // Re-render dashboard visualizations to update gridlines and text labels
    if (activeTab === "dashboard") {
        loadDashboardData();
    }
}

// Update the real-time clock
function startClock() {
    const clock = document.getElementById("current-time");
    setInterval(() => {
        const now = new Date();
        clock.textContent = now.toTimeString().split(" ")[0];
    }, 1000);
}

// Show toast notification
function showToast(message, type = "success") {
    const toast = document.getElementById("notification-toast");
    toast.textContent = message;
    toast.className = `toast-message ${type}`;
    toast.style.display = "block";
    
    setTimeout(() => {
        toast.style.display = "none";
    }, 3000);
}

// Fetch all initial data
async function initApp() {
    try {
        document.getElementById("sync-status").textContent = "正在同步数据...";
        
        // 1. Fetch metadata
        const metaRes = await fetch(`${API_BASE}/api/metadata`);
        metadataCache = await metaRes.json();
        populateLogFormDropdowns();

        // 2. Fetch orders
        const ordersRes = await fetch(`${API_BASE}/api/orders`);
        ordersCache = await ordersRes.json();
        
        // 3. Fetch logs
        const logsRes = await fetch(`${API_BASE}/api/logs`);
        logsCache = await logsRes.json();

        // Load active view
        refreshActiveTab();
        
        document.getElementById("sync-status").textContent = "数据已同步";
        document.getElementById("sync-status").parentElement.querySelector(".pulse-dot").style.backgroundColor = "var(--success)";
    } catch (err) {
        console.error(err);
        showToast("无法连接服务器或同步数据失败", "error");
        document.getElementById("sync-status").textContent = "连接失败";
        document.getElementById("sync-status").parentElement.querySelector(".pulse-dot").style.backgroundColor = "var(--danger)";
    }
}

// Switch tabs in sidebar
function switchTab(tabName) {
    activeTab = tabName;
    document.querySelectorAll(".tab-btn").forEach(btn => btn.classList.remove("active"));
    document.querySelectorAll(".tab-view").forEach(view => view.classList.remove("active"));
    
    document.getElementById(`tab-btn-${tabName}`).classList.add("active");
    document.getElementById(`view-${tabName}`).classList.add("active");
    
    refreshActiveTab();
}

// Reload tab contents
async function refreshActiveTab() {
    if (activeTab === "dashboard") {
        await loadDashboardData();
    } else if (activeTab === "orders") {
        await loadOrdersList();
    } else if (activeTab === "logs") {
        await loadLogsList();
    }
}

// --- TAB 1: DASHBOARD ---
async function loadDashboardData() {
    try {
        const res = await fetch(`${API_BASE}/api/dashboard`);
        const data = await res.json();
        
        // Populate KPIs
        document.getElementById("kpi-total-orders").textContent = data.kpi.total_orders;
        document.getElementById("kpi-completed-orders").textContent = data.kpi.completed_orders;
        document.getElementById("kpi-ongoing-orders").textContent = data.kpi.ongoing_orders;
        
        const delayVal = data.kpi.delayed_orders;
        document.getElementById("kpi-delayed-orders").textContent = delayVal;
        const delayCard = document.getElementById("kpi-delay-card");
        if (delayVal > 0) {
            delayCard.classList.add("danger");
            delayCard.querySelector(".kpi-icon").textContent = "🚨";
        } else {
            delayCard.classList.remove("danger");
            delayCard.querySelector(".kpi-icon").textContent = "⚠️";
        }
        
        document.getElementById("kpi-today-volume").textContent = data.kpi.today_volume;
        document.getElementById("kpi-month-volume").textContent = data.kpi.month_volume;

        // Render charts
        renderProcessChart(data.process_completion);
        renderPersonnelChart(data.personnel_performance);
        
        // Render recent logs
        renderRecentLogs(data.recent_logs);
        
        // Render Gantt
        // Reload fresh orders list before drawing Gantt
        const ordersRes = await fetch(`${API_BASE}/api/orders`);
        ordersCache = await ordersRes.json();
        renderGanttChart();
        
    } catch (err) {
        console.error("Dashboard error:", err);
    }
}

function renderRecentLogs(logs) {
    const tbody = document.getElementById("recent-logs-list");
    tbody.innerHTML = "";
    if (logs.length === 0) {
        tbody.innerHTML = `<tr><td colspan="8" class="text-center">暂无日报数据</td></tr>`;
        return;
    }
    
    logs.forEach(log => {
        const tr = document.createElement("tr");
        tr.innerHTML = `
            <td>${log.date}</td>
            <td>${log.customer}</td>
            <td>${log.order_no}</td>
            <td>${log.product_code}</td>
            <td><span class="badge primary">${log.process_name}</span></td>
            <td>${log.pic}</td>
            <td><strong>${log.qty}</strong></td>
            <td>${log.remark || "-"}</td>
        `;
        tbody.appendChild(tr);
    });
}

function renderProcessChart(stats) {
    const ctx = document.getElementById("chart-process-completion").getContext("2d");
    
    const labels = Object.keys(stats);
    const completedData = labels.map(k => stats[k].completed);
    const totalData = labels.map(k => stats[k].total);
    // Calc percentages
    const percentageData = labels.map(k => {
        const total = stats[k].total;
        return total > 0 ? Math.round((stats[k].completed / total) * 100) : 0;
    });

    if (processChartInstance) {
        processChartInstance.destroy();
    }

    processChartInstance = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [
                {
                    label: '完工数量',
                    data: completedData,
                    backgroundColor: 'rgba(16, 185, 129, 0.75)',
                    borderColor: '#10b981',
                    borderWidth: 1,
                    borderRadius: 4
                },
                {
                    label: '订单总量',
                    data: totalData,
                    backgroundColor: getBarBgColor(),
                    borderColor: getBarBorderColor(),
                    borderWidth: 1,
                    borderRadius: 4
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    labels: { color: getTextColor(), font: { family: 'Outfit' } }
                },
                tooltip: {
                    callbacks: {
                        afterLabel: function(context) {
                            const index = context.dataIndex;
                            return `完工率: ${percentageData[index]}%`;
                        }
                    }
                }
            },
            scales: {
                x: { ticks: { color: getTextColor() }, grid: { color: getGridColor() } },
                y: { ticks: { color: getTextColor(), stepSize: 1 }, grid: { color: getGridColor() } }
            }
        }
    });
}

function renderPersonnelChart(data) {
    const ctx = document.getElementById("chart-personnel-load").getContext("2d");
    
    if (personnelChartInstance) {
        personnelChartInstance.destroy();
    }

    personnelChartInstance = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: data.labels,
            datasets: [{
                label: '完成总量',
                data: data.values,
                backgroundColor: 'rgba(139, 92, 246, 0.7)',
                borderColor: '#8b5cf6',
                borderWidth: 1,
                borderRadius: 4
            }]
        },
        options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false }
            },
            scales: {
                x: { ticks: { color: getTextColor() }, grid: { color: getGridColor() } },
                y: { ticks: { color: getTextColor() }, grid: { display: false } }
            }
        }
    });
}

// Custom SVG/HTML Gantt Chart Renderer
function renderGanttChart() {
    const query = document.getElementById("gantt-search").value.toLowerCase().strip();
    const filteredOrders = ordersCache.filter(o => 
        o.order_no.toString().includes(query) || 
        o.spec.toLowerCase().includes(query) ||
        o.customer.toLowerCase().includes(query)
    );

    const datesHeader = document.getElementById("gantt-timeline-dates");
    const rowsContainer = document.getElementById("gantt-rows");
    
    datesHeader.innerHTML = "";
    rowsContainer.innerHTML = "";

    if (filteredOrders.length === 0) {
        datesHeader.innerHTML = `<div class="gantt-col-name"> timeline </div>`;
        rowsContainer.innerHTML = `<div style="padding: 2rem; text-align: center; color: var(--text-secondary)">没有匹配的订单数据</div>`;
        return;
    }

    // 1. Calculate the min and max dates of all orders to define the timeline range
    let minDate = null;
    let maxDate = null;
    
    filteredOrders.forEach(o => {
        o.processes.forEach(p => {
            const dates = [p.plan_start, p.plan_end, p.actual_start, p.actual_end].filter(Boolean);
            dates.forEach(d => {
                const dt = new Date(d);
                if (!minDate || dt < minDate) minDate = dt;
                if (!maxDate || dt > maxDate) maxDate = dt;
            });
        });
    });

    // Fallback if no dates exist
    if (!minDate) minDate = new Date();
    if (!maxDate) maxDate = new Date();

    // Pad range by 2 days before and 5 days after
    minDate.setDate(minDate.getDate() - 2);
    maxDate.setDate(maxDate.getDate() + 7);

    // Generate Dates List
    const datesList = [];
    let curr = new Date(minDate);
    const todayStr = new Date().toISOString().split("T")[0];
    
    while (curr <= maxDate) {
        datesList.push(new Date(curr));
        curr.setDate(curr.getDate() + 1);
    }

    // Render Timeline Header
    const colNameDiv = document.createElement("div");
    colNameDiv.className = "gantt-col-name";
    colNameDiv.textContent = "订单与生产工序计划";
    datesHeader.appendChild(colNameDiv);

    const datesWrapper = document.createElement("div");
    datesWrapper.className = "gantt-col-dates";
    
    datesList.forEach(d => {
        const cell = document.createElement("div");
        const month = d.getMonth() + 1;
        const date = d.getDate();
        const dStr = d.toISOString().split("T")[0];
        
        cell.className = "gantt-date-cell";
        if (dStr === todayStr) {
            cell.classList.add("today-line");
            cell.innerHTML = `<strong>今</strong><span>${month}/${date}</span>`;
        } else {
            cell.innerHTML = `<strong>${date}</strong><span>${month}月</span>`;
        }
        datesWrapper.appendChild(cell);
    });
    datesHeader.appendChild(datesWrapper);

    // Date calculations helper
    const getDaysDiff = (d1, d2) => {
        const dt1 = new Date(d1);
        const dt2 = new Date(d2);
        return Math.round((dt2 - dt1) / (1000 * 60 * 60 * 24));
    };

    // Render Gantt Rows for each Order (Expanded by default)
    filteredOrders.forEach(o => {
        const orderRow = document.createElement("div");
        orderRow.className = "gantt-row expanded";
        orderRow.id = `gantt-order-row-${o.no}`;
        
        // Header Column (Left)
        const orderHeader = document.createElement("div");
        orderHeader.className = "gantt-order-header";
        orderHeader.innerHTML = `
            <div class="gantt-order-info">
                <span>#${o.order_no} (${o.customer}) [${o.qty}台]</span>
                <span class="order-spec">${o.spec}</span>
            </div>
            <span class="gantt-expand-icon">▶</span>
        `;
        
        // Toggle expand/collapse
        orderHeader.addEventListener("click", () => {
            orderRow.classList.toggle("expanded");
        });
        orderRow.appendChild(orderHeader);

        // Background grid ticks for the order main row
        const timelineCells = document.createElement("div");
        timelineCells.className = "gantt-timeline-cells";
        
        datesList.forEach(d => {
            const tick = document.createElement("div");
            tick.className = "gantt-grid-tick";
            if (d.toISOString().split("T")[0] === todayStr) {
                tick.classList.add("today-line");
            }
            timelineCells.appendChild(tick);
        });
        orderRow.appendChild(timelineCells);
        rowsContainer.appendChild(orderRow);

        // Sub-rows wrapper (for processes details)
        const subRowsWrapper = document.createElement("div");
        subRowsWrapper.className = "gantt-subrows-wrapper";
        
        o.processes.forEach(p => {
            const subRow = document.createElement("div");
            subRow.className = "gantt-subrow";
            
            const titleCol = document.createElement("div");
            titleCol.className = "gantt-proc-title";
            titleCol.textContent = p.name;
            subRow.appendChild(titleCol);

            const barContainer = document.createElement("div");
            barContainer.className = "gantt-timeline-cells";
            
            // Add grid lines
            datesList.forEach(d => {
                const tick = document.createElement("div");
                tick.className = "gantt-grid-tick";
                if (d.toISOString().split("T")[0] === todayStr) {
                    tick.classList.add("today-line");
                }
                barContainer.appendChild(tick);
            });

            // 1. Draw Plan Bar
            if (p.plan_start && p.plan_end) {
                const startOffsetDays = getDaysDiff(minDate, p.plan_start);
                const durationDays = getDaysDiff(p.plan_start, p.plan_end) + 1;
                
                const planBar = document.createElement("div");
                planBar.className = "gantt-bar plan-bar";
                planBar.style.left = `${startOffsetDays * 32}px`;
                planBar.style.width = `${durationDays * 32}px`;
                planBar.setAttribute("data-tooltip", `计划: ${p.plan_start} 至 ${p.plan_end} (${p.plan_days}天)`);
                barContainer.appendChild(planBar);
            }

            // 2. Draw Actual Bar
            if (p.actual_start) {
                const endVal = p.actual_end || todayStr; // If ongoing, draw up to today
                const startOffsetDays = getDaysDiff(minDate, p.actual_start);
                const durationDays = getDaysDiff(p.actual_start, endVal) + 1;
                
                const actualBar = document.createElement("div");
                actualBar.className = "gantt-bar actual-bar";
                actualBar.style.left = `${startOffsetDays * 32}px`;
                actualBar.style.width = `${durationDays * 32}px`;
                
                let isProcDelayed = false;
                if (p.plan_end && !p.actual_end && todayStr > p.plan_end) {
                    isProcDelayed = true;
                } else if (p.plan_end && p.actual_end && p.actual_end > p.plan_end) {
                    isProcDelayed = true;
                }
                
                if (isProcDelayed) {
                    actualBar.classList.add("delayed");
                }

                const labelStatus = p.actual_end ? `实际完工: ${p.actual_end}` : `进行中 (今日)`;
                actualBar.setAttribute("data-tooltip", `实际: ${p.actual_start} 至 ${labelStatus} (${p.actual_days || getDaysDiff(p.actual_start, todayStr)+1}天)`);
                barContainer.appendChild(actualBar);
            }

            subRow.appendChild(barContainer);
            subRowsWrapper.appendChild(subRow);
        });

        rowsContainer.appendChild(subRowsWrapper);
    });
    handleGanttHeaderSticky();
}

// --- TAB 2: ORDERS MANAGEMENT ---
async function loadOrdersList() {
    try {
        const res = await fetch(`${API_BASE}/api/orders`);
        ordersCache = await res.json();
        
        const searchQuery = document.getElementById("order-search").value.toLowerCase().strip();
        const statusFilter = document.getElementById("order-status-filter").value;
        
        const tbody = document.getElementById("orders-list");
        tbody.innerHTML = "";

        const filtered = ordersCache.filter(o => {
            const matchesSearch = o.order_no.toString().includes(searchQuery) || 
                                  o.spec.toLowerCase().includes(searchQuery) || 
                                  o.customer.toLowerCase().includes(searchQuery);
            const matchesStatus = statusFilter === "" || o.status === statusFilter;
            return matchesSearch && matchesStatus;
        });

        if (filtered.length === 0) {
            tbody.innerHTML = `<tr><td colspan="10" class="text-center">没有找到对应的订单</td></tr>`;
            return;
        }

        filtered.forEach(o => {
            const tr = document.createElement("tr");
            
            let statusBadge = "badge primary";
            if (o.status === "已完成") statusBadge = "badge success";
            if (o.status === "未开始") statusBadge = "badge warning";
            
            tr.innerHTML = `
                <td>${o.no}</td>
                <td><strong>#${o.order_no}</strong></td>
                <td>${o.customer}</td>
                <td>${o.spec}</td>
                <td><strong>${o.qty}</strong></td>
                <td>${o.order_date}</td>
                <td>${o.delivery_date}</td>
                <td>${o.cycle || "-"}</td>
                <td><span class="${statusBadge}">${o.status || "未开始"}</span></td>
                <td>
                    <div class="row-actions">
                        <button class="table-btn edit" onclick="editOrderRow(${o.excel_row})">⚙️ 编辑进度</button>
                    </div>
                </td>
            `;
            tbody.appendChild(tr);
        });
    } catch (err) {
        console.error(err);
    }
}

function editOrderRow(excelRow) {
    const order = ordersCache.find(o => o.excel_row === excelRow);
    if (order) {
        openOrderModal(order);
    }
}

// --- TAB 3: DAILY LOGS & REGISTRATION ---
function populateLogFormDropdowns() {
    // 1. Process dropdown
    const procSel = document.getElementById("log-process");
    procSel.innerHTML = '<option value="">-- 选择工序 --</option>';
    metadataCache.forEach(meta => {
        const opt = document.createElement("option");
        opt.value = meta.code;
        opt.textContent = `${meta.code} (${meta.name})`;
        procSel.appendChild(opt);
    });
}

function onLogOrderChange() {
    const orderNo = parseInt(document.getElementById("log-order-no").value);
    const prodInput = document.getElementById("log-product-code");
    const custInput = document.getElementById("log-customer");
    
    custInput.value = "";
    
    // Find all matching orders in cache
    const matchedOrders = ordersCache.filter(o => o.order_no === orderNo);
    
    if (matchedOrders.length > 0) {
        // Autofill customer from first matched order
        custInput.value = matchedOrders[0].customer;
        // Autofill spec
        prodInput.value = matchedOrders[0].spec;
        onLogProductChange();
    }
}

function onLogProductChange() {
    const orderNo = parseInt(document.getElementById("log-order-no").value);
    const spec = document.getElementById("log-product-code").value;
    const order = ordersCache.find(o => o.order_no === orderNo && o.spec === spec);
    if (order) {
        document.getElementById("log-qty").value = order.qty;
    }
}

function onLogProcessChange() {
    const procCode = document.getElementById("log-process").value;
    const meta = metadataCache.find(m => m.code === procCode);
    if (meta) {
        document.getElementById("log-pic").value = meta.pic;
    }
}

async function loadLogsList() {
    try {
        const res = await fetch(`${API_BASE}/api/logs`);
        logsCache = await res.json();
        
        const query = document.getElementById("log-search").value.toLowerCase().strip();
        const tbody = document.getElementById("logs-history-list");
        tbody.innerHTML = "";

        const filtered = logsCache.filter(log => 
            log.order_no.toString().includes(query) || 
            log.product_code.toLowerCase().includes(query) ||
            log.pic.toLowerCase().includes(query) ||
            log.process_name.toLowerCase().includes(query)
        );

        if (filtered.length === 0) {
            tbody.innerHTML = `<tr><td colspan="7" class="text-center">没有找到对应的日报登记</td></tr>`;
            return;
        }

        // Sort descending by date
        filtered.sort((a,b) => b.date.localeCompare(a.date));

        filtered.forEach(log => {
            const tr = document.createElement("tr");
            tr.innerHTML = `
                <td>${log.date}</td>
                <td><strong>#${log.order_no}</strong></td>
                <td>${log.product_code}</td>
                <td><span class="badge primary">${log.process_name}</span></td>
                <td><strong>${log.qty}台</strong></td>
                <td>${log.pic}</td>
                <td>
                    <div class="row-actions">
                        <button class="table-btn edit" onclick="editLogEntry(${log.id})">✏️</button>
                        <button class="table-btn delete" onclick="deleteLogEntry(${log.id})">🗑️</button>
                    </div>
                </td>
            `;
            tbody.appendChild(tr);
        });
    } catch (err) {
        console.error(err);
    }
}

function editLogEntry(logId) {
    const log = logsCache.find(l => l.id === logId);
    if (log) {
        document.getElementById("log-id").value = log.id;
        document.getElementById("log-date").value = log.date;
        document.getElementById("log-order-no").value = log.order_no;
        document.getElementById("log-customer").value = log.customer || "";
        document.getElementById("log-product-code").value = log.product_code;
        document.getElementById("log-process").value = log.process_code;
        document.getElementById("log-qty").value = log.qty;
        document.getElementById("log-pic").value = log.pic;
        document.getElementById("log-remark").value = log.remark || "";
        
        document.getElementById("btn-submit-log").textContent = "修改日志";
        showToast(`已加载日志 #${logId} 进行编辑`);
    }
}

async function deleteLogEntry(logId) {
    if (confirm(`确定要删除第 #${logId} 号日报记录吗？删除后Excel和看板数据将自动重算。`)) {
        try {
            const res = await fetch(`${API_BASE}/api/logs/${logId}`, { method: "DELETE" });
            const result = await res.json();
            if (result.status === "success") {
                showToast("日报记录已成功删除");
                initApp(); // Full reload to trigger status recalculations
            }
        } catch (err) {
            showToast("删除日志失败", "error");
        }
    }
}

async function submitDailyLog(event) {
    event.preventDefault();
    const logId = document.getElementById("log-id").value;
    
    const payload = {
        date: document.getElementById("log-date").value,
        customer: document.getElementById("log-customer").value,
        order_no: parseInt(document.getElementById("log-order-no").value),
        product_code: document.getElementById("log-product-code").value,
        process_code: document.getElementById("log-process").value,
        qty: parseInt(document.getElementById("log-qty").value),
        pic: document.getElementById("log-pic").value,
        remark: document.getElementById("log-remark").value
    };

    try {
        let url = `${API_BASE}/api/logs`;
        let method = "POST";
        
        if (logId) {
            url = `${API_BASE}/api/logs/${logId}`;
            method = "PUT";
        }
        
        const res = await fetch(url, {
            method: method,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload)
        });
        
        const result = await res.json();
        if (result.status === "success") {
            showToast(logId ? "日报登记修改成功！" : "日报登记添加成功！");
            resetLogForm();
            initApp();
        } else {
            showToast("提交失败: " + result.detail, "error");
        }
    } catch (err) {
        showToast("提交请求错误", "error");
    }
}

function resetLogForm() {
    document.getElementById("daily-log-form").reset();
    document.getElementById("log-id").value = "";
    document.getElementById("btn-submit-log").textContent = "提交保存";
}

// --- MODAL & ORDER DIALOG LOGIC ---
let activeModalTab = "basic";

function openOrderModal(order = null) {
    const modal = document.getElementById("order-modal");
    const container = document.getElementById("modal-processes-rows-container");
    container.innerHTML = "";
    
    if (order) {
        document.getElementById("modal-title").textContent = `编辑进度 - 订单 #${order.order_no}`;
        document.getElementById("order-excel-row").value = order.excel_row;
        document.getElementById("order-no-val").value = order.order_no;
        document.getElementById("order-customer").value = order.customer;
        document.getElementById("order-spec").value = order.spec;
        document.getElementById("order-qty").value = order.qty;
        document.getElementById("order-status").value = order.status;
        document.getElementById("order-date-val").value = order.order_date;
        document.getElementById("order-delivery-val").value = order.delivery_date;
        
        // Render 7 processes scheduling inputs
        const procList = order.processes;
        procList.forEach((p, idx) => {
            const row = document.createElement("div");
            row.className = "process-row";
            row.innerHTML = `
                <div class="cell title">${p.name}</div>
                <div class="cell date-input"><input type="date" name="plan_start_${idx}" value="${p.plan_start || ""}"></div>
                <div class="cell date-input"><input type="date" name="plan_end_${idx}" value="${p.plan_end || ""}"></div>
                <div class="cell date-input"><input type="date" name="actual_start_${idx}" value="${p.actual_start || ""}"></div>
                <div class="cell date-input"><input type="date" name="actual_end_${idx}" value="${p.actual_end || ""}"></div>
            `;
            container.appendChild(row);
        });
    } else {
        // Create new order modal setting placeholders
        document.getElementById("modal-title").textContent = "新建生产订单";
        document.getElementById("order-form").reset();
        document.getElementById("order-excel-row").value = "";
        document.getElementById("order-status").value = "未开始";
        
        const defaultProcs = ["备料", "装配", "调试", "封胶", "老化", "检测", "打包"];
        defaultProcs.forEach((name, idx) => {
            const row = document.createElement("div");
            row.className = "process-row";
            row.innerHTML = `
                <div class="cell title">${name}</div>
                <div class="cell date-input"><input type="date" name="plan_start_${idx}"></div>
                <div class="cell date-input"><input type="date" name="plan_end_${idx}"></div>
                <div class="cell date-input"><input type="date" name="actual_start_${idx}" readonly disabled></div>
                <div class="cell date-input"><input type="date" name="actual_end_${idx}" readonly disabled></div>
            `;
            container.appendChild(row);
        });
    }
    
    switchModalTab("basic");
    modal.classList.add("active");
}

function closeOrderModal() {
    document.getElementById("order-modal").classList.remove("active");
}

function switchModalTab(tabName) {
    activeModalTab = tabName;
    document.getElementById("modal-tab-basic").className = tabName === "basic" ? "modal-tabactive" : "";
    document.getElementById("modal-tab-processes").className = tabName === "processes" ? "modal-tabactive" : "";
    
    document.getElementById("modal-view-basic").className = tabName === "basic" ? "modal-tab-view active" : "modal-tab-view";
    document.getElementById("modal-view-processes").className = tabName === "processes" ? "modal-tab-view active" : "modal-tab-view";
}

async function submitOrder(event) {
    event.preventDefault();
    const excelRow = document.getElementById("order-excel-row").value;
    
    // Build order object
    const payload = {
        order_no: parseInt(document.getElementById("order-no-val").value),
        customer: document.getElementById("order-customer").value,
        spec: document.getElementById("order-spec").value,
        qty: parseInt(document.getElementById("order-qty").value),
        order_date: document.getElementById("order-date-val").value,
        delivery_date: document.getElementById("order-delivery-val").value,
        status: document.getElementById("order-status").value,
        processes: []
    };

    if (excelRow) {
        payload["excel_row"] = parseInt(excelRow);
    }

    const defaultProcs = ["备料", "装配", "调试", "封胶", "老化", "检测", "打包"];
    defaultProcs.forEach((name, idx) => {
        const planStart = document.getElementsByName(`plan_start_${idx}`)[0].value;
        const planEnd = document.getElementsByName(`plan_end_${idx}`)[0].value;
        const actualStart = document.getElementsByName(`actual_start_${idx}`)[0].value;
        const actualEnd = document.getElementsByName(`actual_end_${idx}`)[0].value;
        
        payload.processes.push({
            name: name,
            status: actualEnd ? "完成" : (actualStart ? "进行中" : "未开始"),
            plan_start: planStart || null,
            plan_end: planEnd || null,
            actual_start: actualStart || null,
            actual_end: actualEnd || null
        });
    });

    try {
        let url = `${API_BASE}/api/orders`;
        let method = "POST";
        
        if (excelRow) {
            url = `${API_BASE}/api/orders/${excelRow}`;
            method = "PUT";
        }
        
        const res = await fetch(url, {
            method: method,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload)
        });
        
        const result = await res.json();
        if (result.status === "success") {
            showToast("订单计划与进度修改保存成功！");
            closeOrderModal();
            initApp();
        } else {
            showToast("订单保存失败: " + result.detail, "error");
        }
    } catch (err) {
        showToast("提交订单接口发生错误", "error");
    }
}

// Utility extension to strip strings
String.prototype.strip = function() {
    return this.replace(/^\s+|\s+$/g, '');
};

// Keep Gantt header sticky vertically relative to viewport
function handleGanttHeaderSticky() {
    if (activeTab !== "dashboard") return;
    const header = document.getElementById("gantt-timeline-dates");
    if (!header) return;
    const wrapper = header.parentElement;
    if (!wrapper) return;
    const rect = wrapper.getBoundingClientRect();
    const appHeaderHeight = 72; // height of app-header
    
    if (rect.top < appHeaderHeight) {
        const maxOffset = rect.height - header.offsetHeight;
        let offset = appHeaderHeight - rect.top;
        if (offset > maxOffset) offset = maxOffset;
        header.style.transform = `translateY(${offset}px)`;
    } else {
        header.style.transform = "translateY(0)";
    }
}
