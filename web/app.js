/* ================================================================
   DevOpsAudit — app.js  (v2 — fixed layout + stat logic)
   ================================================================ */

// ── Mock Cloud State ─────────────────────────────────────────────
const MOCK_CLOUD_STATE = [
  { type: "ComputeNode",      name: "PaymentGateway" },
  { type: "DatabaseNode",     name: "LedgerDB" },
  { type: "SecurityGroupNode",name: "PublicFacingGroup", open_ports: [22, 443] }
];

// ── Graph State ──────────────────────────────────────────────────
let graphState = {
  nodes: [],
  edges: [],
  sandboxNodes: [],
  sandboxEdges: []
};

// ── Agent Definitions ────────────────────────────────────────────
const AGENTS = [
  {
    id: "TopologySentinel",
    icon: "🔍",
    name: "TopologySentinel",
    desc: "BFS graph traversal · Checks SecurityGroupNode against hardcoded baseline · Detects unauthorized open ports"
  },
  {
    id: "BlastRadiusEvaluator",
    icon: "💥",
    name: "BlastRadiusEvaluator",
    desc: "Spawned on compromised node · Traverses DependencyEdge(s) · Calculates total financial risk"
  },
  {
    id: "RemediationOrchestrator",
    icon: "🔧",
    name: "RemediationOrchestrator",
    desc: "Generates Terraform patch via mock LLM · Returns patch object to close unauthorized ports"
  },
  {
    id: "ComplianceGuardrail",
    icon: "🛡️",
    name: "ComplianceGuardrail",
    desc: "Validates patch against compliance policy · Returns ComplianceStatus enum (APPROVED / REJECTED)"
  },
  {
    id: "ChaosTester",
    icon: "🌀",
    name: "ChaosTester",
    desc: "Spawns SandboxRoot · Deep-copies compromised node · Applies patch · Verifies traversal · Commits if success"
  }
];

// ── Helpers ──────────────────────────────────────────────────────
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function nowStr() {
  const d = new Date();
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map(n => String(n).padStart(2, "0")).join(":");
}

function log(type, tag, tagClass, msg) {
  const tb = document.getElementById("terminalBody");
  const div = document.createElement("div");
  div.className = `terminal-line ${type}`;
  div.innerHTML = `<span class="t-time">${nowStr()}</span><span class="t-tag ${tagClass}">${tag}</span><span>${msg}</span>`;
  tb.appendChild(div);
  tb.scrollTop = tb.scrollHeight;
}

function clearLogs() {
  const tb = document.getElementById("terminalBody");
  tb.innerHTML = `
    <div class="terminal-line welcome"><span class="t-prompt">$</span><span class="t-cmd"> jac run main.jac</span></div>
    <div class="terminal-line info"><span class="t-time">${nowStr()}</span><span class="t-tag tag-system">[SYSTEM]</span><span>Awaiting audit trigger — press <strong>Run Audit</strong>.</span></div>`;
}

function setAgentStatus(id, status) {
  const card = document.getElementById(`agent-${id}`);
  if (!card) return;
  card.classList.remove("active", "done", "error");
  if (status === "running") card.classList.add("active");
  else if (status === "done")  card.classList.add("done");
  else if (status === "error") card.classList.add("error");
  const badge = card.querySelector(".agent-status");
  badge.className = `agent-status ${status}`;
  badge.textContent = status.toUpperCase();
  const bar = card.querySelector(".agent-progress");
  bar.style.width = status === "running" ? "55%" : (status === "done" || status === "error") ? "100%" : "0";
}

function setStat(id, value, cls) {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = value;
  el.className = "stat-value" + (cls ? " " + cls : "");
}

function setHeaderStatus(mode, label) {
  document.getElementById("statusDot").className = `status-dot ${mode}`;
  const lbl = document.getElementById("statusLabel");
  lbl.textContent = label;
  lbl.style.color = { running: "var(--amber)", done: "var(--emerald)", error: "var(--rose)" }[mode] || "var(--muted)";
}

// ── Init Graph State ─────────────────────────────────────────────
function initGraphState() {
  graphState.nodes = MOCK_CLOUD_STATE.map(o => ({ ...o, is_compromised: false }));
  graphState.edges = [
    { type: "DependencyEdge",  from: "PaymentGateway", to: "LedgerDB",          criticality: 9, financial_exposure: 1000000 },
    { type: "NetworkRouteEdge",from: "PaymentGateway", to: "PublicFacingGroup" }
  ];
  graphState.sandboxNodes = [];
  graphState.sandboxEdges = [];

  setStat("statNodes", 3);
  setStat("statEdges", 2);
  setStat("statDrifts", "0");
  setStat("statRisk", "$0");
  setStat("statCompliance", "—");
  setStat("statSandbox", "—");
}

// ── Canvas Topology ──────────────────────────────────────────────
const NODE_STYLE = {
  ComputeNode:      { color: "#38bdf8", icon: "⚙️"  },
  DatabaseNode:     { color: "#34d399", icon: "🗄️"  },
  SecurityGroupNode:{ color: "#f87171", icon: "🔒"  },
  SandboxRoot:      { color: "#a78bfa", icon: "🧪"  }
};

// Node layout: computed dynamically from canvas size in getNodePos()
// Main graph: triangular layout; Sandbox: left column with dashed border
let animFrame;
let phase = 0;

function getNodePos(name, W, H) {
  const cx = W * 0.62, cy = H * 0.50; // main cluster center
  const r = Math.min(W, H) * 0.28;    // radius of triangle

  const mainPositions = {
    PaymentGateway:    { x: cx,                  y: cy - r * 0.85 },
    LedgerDB:          { x: cx,                  y: cy + r * 0.85 },
    PublicFacingGroup: { x: cx + r * 0.92,       y: cy            }
  };

  if (mainPositions[name]) return mainPositions[name];

  // Sandbox positions: left column
  const sbx = W * 0.22;
  const sbPositions = {
    SandboxRoot:               { x: W * 0.06,  y: cy },
    Sandbox_PaymentGateway:    { x: sbx,        y: cy - r * 0.75 },
    Sandbox_LedgerDB:          { x: sbx,        y: cy + r * 0.75 },
    Sandbox_PublicFacingGroup: { x: sbx + r * 0.55, y: cy }
  };
  return sbPositions[name] || null;
}

function drawTopology() {
  const canvas = document.getElementById("topologyCanvas");
  const wrap = canvas.parentElement;
  // Set canvas pixel size to match CSS display size
  const W = wrap.clientWidth  || 340;
  const H = wrap.clientHeight || 380;
  canvas.width  = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, W, H);

  const hasSandbox = graphState.sandboxNodes.length > 0;
  const allNodes = [...graphState.nodes, ...graphState.sandboxNodes];
  const allEdges = [...graphState.edges, ...graphState.sandboxEdges];

  // ── Draw sandbox region backdrop ──────────────────────────────
  if (hasSandbox) {
    ctx.save();
    ctx.strokeStyle = "rgba(167,139,250,0.35)";
    ctx.fillStyle   = "rgba(167,139,250,0.04)";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 4]);
    const sbx1 = W * 0.01, sbx2 = W * 0.47;
    const sby1 = H * 0.05, sby2 = H * 0.95;
    const rx = 12;
    ctx.beginPath();
    ctx.moveTo(sbx1 + rx, sby1);
    ctx.lineTo(sbx2 - rx, sby1); ctx.quadraticCurveTo(sbx2, sby1, sbx2, sby1 + rx);
    ctx.lineTo(sbx2, sby2 - rx); ctx.quadraticCurveTo(sbx2, sby2, sbx2 - rx, sby2);
    ctx.lineTo(sbx1 + rx, sby2); ctx.quadraticCurveTo(sbx1, sby2, sbx1, sby2 - rx);
    ctx.lineTo(sbx1, sby1 + rx); ctx.quadraticCurveTo(sbx1, sby1, sbx1 + rx, sby1);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = "bold 10px JetBrains Mono, monospace";
    ctx.fillStyle = "rgba(167,139,250,0.65)";
    ctx.textAlign = "left";
    ctx.fillText("SANDBOX", sbx1 + 10, sby1 + 14);
    ctx.restore();
  }

  // ── Draw edges ──────────────────────────────────────────────
  allEdges.forEach(edge => {
    const fp = getNodePos(edge.from, W, H);
    const tp = getNodePos(edge.to,   W, H);
    if (!fp || !tp) return;

    const isSandbox = !!edge.sandbox;
    const isDep     = edge.type === "DependencyEdge";
    const color = isSandbox ? "rgba(167,139,250,0.5)" : isDep ? "rgba(251,191,36,0.65)" : "rgba(56,189,248,0.55)";

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(fp.x, fp.y);
    ctx.lineTo(tp.x, tp.y);
    ctx.strokeStyle = color;
    ctx.lineWidth = isDep ? 2 : 1.5;
    ctx.setLineDash(isSandbox ? [5, 4] : isDep ? [] : [3, 3]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Arrow head
    const angle = Math.atan2(tp.y - fp.y, tp.x - fp.x);
    const arrowX = tp.x - Math.cos(angle) * 36;
    const arrowY = tp.y - Math.sin(angle) * 36;
    ctx.beginPath();
    ctx.moveTo(arrowX, arrowY);
    ctx.lineTo(arrowX - 9 * Math.cos(angle - 0.38), arrowY - 9 * Math.sin(angle - 0.38));
    ctx.lineTo(arrowX - 9 * Math.cos(angle + 0.38), arrowY - 9 * Math.sin(angle + 0.38));
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();

    // Exposure label on main DependencyEdge only
    if (isDep && !isSandbox) {
      const mx = (fp.x + tp.x) / 2 + 6;
      const my = (fp.y + tp.y) / 2;
      ctx.font = "10px JetBrains Mono, monospace";
      ctx.fillStyle = "rgba(251,191,36,0.85)";
      ctx.textAlign = "left";
      ctx.fillText("$1M exposure", mx, my);
    }
    ctx.restore();
  });

  // ── Draw nodes ──────────────────────────────────────────────
  allNodes.forEach(node => {
    const p = getNodePos(node.name, W, H);
    if (!p) return;
    const style = NODE_STYLE[node.type] || NODE_STYLE.SandboxRoot;
    const comp  = node.is_compromised;
    const pulse = Math.sin(phase + node.name.length * 0.7) * 0.5 + 0.5;
    const R = 28;

    ctx.save();

    // Glow halo (compromised only)
    if (comp) {
      const gr = ctx.createRadialGradient(p.x, p.y, R, p.x, p.y, R + 18 + pulse * 10);
      gr.addColorStop(0, "rgba(248,113,113,0.4)");
      gr.addColorStop(1, "transparent");
      ctx.beginPath();
      ctx.arc(p.x, p.y, R + 18 + pulse * 10, 0, Math.PI * 2);
      ctx.fillStyle = gr;
      ctx.fill();
    }

    // Fill
    const bg = ctx.createRadialGradient(p.x - 5, p.y - 5, 3, p.x, p.y, R);
    bg.addColorStop(0, style.color + "28");
    bg.addColorStop(1, "rgba(8,12,20,0.92)");
    ctx.beginPath();
    ctx.arc(p.x, p.y, R, 0, Math.PI * 2);
    ctx.fillStyle = bg;
    ctx.fill();

    // Stroke
    ctx.beginPath();
    ctx.arc(p.x, p.y, R, 0, Math.PI * 2);
    ctx.strokeStyle = comp
      ? `rgba(248,113,113,${0.55 + pulse * 0.45})`
      : style.color + (node.sandbox ? "99" : "cc");
    ctx.lineWidth = comp ? 2.5 : 1.5;
    ctx.stroke();

    // Icon
    ctx.font = "16px serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(style.icon, p.x, p.y - 3);

    // Name label (short names only)
    const label = node.name.replace("Sandbox_", "SB_");
    ctx.font = `bold ${label.length > 14 ? 8 : 9}px JetBrains Mono, monospace`;
    
    // Draw background pill to prevent line overlap
    const lblWidth = ctx.measureText(label).width;
    ctx.fillStyle = "rgba(14,22,35,0.95)"; // match surface background
    ctx.fillRect(p.x - lblWidth/2 - 4, p.y + R + 3, lblWidth + 8, 12);

    ctx.fillStyle = node.sandbox ? "rgba(167,139,250,0.85)" : style.color;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText(label, p.x, p.y + R + 5);

    // Port badge
    if (node.type === "SecurityGroupNode" && node.open_ports) {
      ctx.font = "8px JetBrains Mono, monospace";
      ctx.fillStyle = comp ? "#f87171" : "#94a3b8";
      ctx.fillText(`ports: [${node.open_ports.join(", ")}]`, p.x, p.y + R + 17);
    }

    ctx.restore();
  });
}

function startCanvasLoop() {
  cancelAnimationFrame(animFrame);
  function tick() {
    phase += 0.025;
    drawTopology();
    animFrame = requestAnimationFrame(tick);
  }
  tick();
}

// ── Render Agent Cards ───────────────────────────────────────────
function renderAgents() {
  const container = document.getElementById("agentsList");
  container.innerHTML = "";
  AGENTS.forEach(a => {
    const card = document.createElement("div");
    card.className = "agent-card";
    card.id = `agent-${a.id}`;
    card.innerHTML = `
      <div class="agent-icon">${a.icon}</div>
      <div class="agent-body">
        <div class="agent-name">${a.name}</div>
        <div class="agent-desc">${a.desc}</div>
      </div>
      <div class="agent-status idle">IDLE</div>
      <div class="agent-progress"></div>`;
    container.appendChild(card);
  });
}

function renderMockJson() {
  document.getElementById("mockJson").textContent =
    JSON.stringify(MOCK_CLOUD_STATE, null, 2);
}

// ── Audit Pipeline ───────────────────────────────────────────────
let auditRunning = false;

async function runAudit() {
  if (auditRunning) return;
  auditRunning = true;
  const btn = document.getElementById("runBtn");
  btn.disabled = true;

  // Reset everything
  AGENTS.forEach(a => setAgentStatus(a.id, "idle"));
  initGraphState();
  clearLogs();
  setHeaderStatus("running", "AUDIT RUNNING");

  // ── INIT (0:00 - 0:08) ────────────────────────────────────────
  log("info",    "[MAIN]",  "tag-init",     "Initializing graph from mock_cloud_state.json...");
  await sleep(3000);
  log("special", "[INIT]",  "tag-init",     "Graph ready — 3 nodes, 2 edges loaded");
  await sleep(2500);
  log("info",    "[INIT]",  "tag-init",     "DependencyEdge: PaymentGateway → LedgerDB (criticality=9, exposure=$1,000,000)");
  log("info",    "[INIT]",  "tag-init",     "NetworkRouteEdge: PaymentGateway → PublicFacingGroup");
  await sleep(2500);

  // ── AGENT 1: TopologySentinel (0:08 - 0:18) ────────────────────
  setAgentStatus("TopologySentinel", "running");
  log("warn",  "[SENTINEL]", "tag-sentinel", "Starting BFS traversal...");
  await sleep(2500);
  log("warn",  "[SENTINEL]", "tag-sentinel", "Node: PaymentGateway (ComputeNode) — ✓ OK");
  await sleep(2000);
  log("warn",  "[SENTINEL]", "tag-sentinel", "Node: LedgerDB (DatabaseNode) — ✓ OK");
  await sleep(2000);
  log("warn",  "[SENTINEL]", "tag-sentinel", "Node: PublicFacingGroup (SecurityGroupNode) — checking ports...");
  await sleep(2500);
  log("error", "[SENTINEL]", "tag-sentinel", "⚠️ DRIFT DETECTED on <strong>PublicFacingGroup</strong> — Port 22 open (baseline: [443] only)");

  const sgNode = graphState.nodes.find(n => n.name === "PublicFacingGroup");
  if (sgNode) sgNode.is_compromised = true;
  setStat("statDrifts", "1", "danger");
  setAgentStatus("TopologySentinel", "done");
  await sleep(1500);

  // ── AGENT 2: BlastRadiusEvaluator (0:18 - 0:28) ───────────────
  setAgentStatus("BlastRadiusEvaluator", "running");
  log("warn", "[BLAST]", "tag-blast", "Spawned on compromised node PublicFacingGroup");
  await sleep(2500);
  log("warn", "[BLAST]", "tag-blast", "Traversing NetworkRouteEdge ← PaymentGateway");
  await sleep(2500);
  log("warn", "[BLAST]", "tag-blast", "Traversing DependencyEdge → LedgerDB | financial_exposure = $1,000,000");
  await sleep(2500);
  log("warn", "[BLAST]", "tag-blast", "💰 Total exposure: <strong>$1,000,000</strong> across 1 compute + 1 database node");
  setStat("statRisk", "$1,000,000", "danger");
  setAgentStatus("BlastRadiusEvaluator", "done");
  await sleep(2000);

  // ── AGENT 3: RemediationOrchestrator (0:28 - 0:38) ────────────
  setAgentStatus("RemediationOrchestrator", "running");
  log("info", "[ORCHESTRATOR]", "tag-orch", "Invoking LLM patch generator (mocked)...");
  await sleep(4000);

  const patch = { target_node: "PublicFacingGroup", set_open_ports: [443] };
  log("info", "[ORCHESTRATOR]", "tag-orch", "Patch received from LLM:");
  const tb = document.getElementById("terminalBody");
  const pblock = document.createElement("div");
  pblock.className = "terminal-line";
  pblock.innerHTML = `<pre class="patch-block">${JSON.stringify(patch, null, 2)}</pre>`;
  tb.appendChild(pblock);
  tb.scrollTop = tb.scrollHeight;
  setAgentStatus("RemediationOrchestrator", "done");
  await sleep(3000);

  // ── AGENT 4: ComplianceGuardrail (0:38 - 0:48) ────────────────
  setAgentStatus("ComplianceGuardrail", "running");
  log("success", "[COMPLIANCE]", "tag-compliance", "Validating patch against policy ruleset...");
  await sleep(2500);
  log("success", "[COMPLIANCE]", "tag-compliance", "Rule 1: Port 22 absent in set_open_ports — ✅ PASS");
  await sleep(1500);
  log("success", "[COMPLIANCE]", "tag-compliance", "Rule 2: Port 443 present — ✅ PASS");
  await sleep(1500);
  log("success", "[COMPLIANCE]", "tag-compliance", "Rule 3: No extraneous ports — ✅ PASS");
  await sleep(1500);
  log("success", "[COMPLIANCE]", "tag-compliance", "🛡️ ComplianceStatus → <strong>APPROVED</strong>");
  setStat("statCompliance", "APPROVED", "success");
  setAgentStatus("ComplianceGuardrail", "done");
  await sleep(2000);

  // ── AGENT 5: ChaosTester (0:48 - 1:04) ────────────────────────
  setAgentStatus("ChaosTester", "running");
  log("special", "[CHAOS TWIN]", "tag-chaos", "Spawning isolated sandbox environment...");
  await sleep(3000);

  // Create sandbox
  graphState.sandboxNodes = [
    { type: "SandboxRoot",         name: "SandboxRoot",               sandbox: true },
    { type: "ComputeNode",         name: "Sandbox_PaymentGateway",    sandbox: true },
    { type: "SecurityGroupNode",   name: "Sandbox_PublicFacingGroup", sandbox: true, open_ports: [22, 443], is_compromised: false },
    { type: "DatabaseNode",        name: "Sandbox_LedgerDB",          sandbox: true }
  ];
  graphState.sandboxEdges = [
    { type: "DependencyEdge",   from: "Sandbox_PaymentGateway", to: "Sandbox_LedgerDB",          sandbox: true, financial_exposure: 1000000 },
    { type: "NetworkRouteEdge", from: "Sandbox_PaymentGateway", to: "Sandbox_PublicFacingGroup",  sandbox: true }
  ];
  setStat("statNodes", graphState.nodes.length + graphState.sandboxNodes.length);
  setStat("statEdges", graphState.edges.length + graphState.sandboxEdges.length);
  setStat("statSandbox", "SPAWNED");
  log("special", "[CHAOS TWIN]", "tag-chaos", "Cloned: PaymentGateway, PublicFacingGroup, LedgerDB → sandbox");
  await sleep(3000);

  // Apply patch in sandbox
  const sandboxSG = graphState.sandboxNodes.find(n => n.name === "Sandbox_PublicFacingGroup");
  if (sandboxSG) sandboxSG.open_ports = [443];
  log("special", "[CHAOS TWIN]", "tag-chaos", "Applied patch: Sandbox_PublicFacingGroup ports → [443]");
  await sleep(3000);

  log("special", "[CHAOS TWIN]", "tag-chaos", "Verifying traversal: SB_PaymentGateway → SB_PublicFacingGroup → SB_LedgerDB");
  await sleep(4000);

  const routeOk = !!graphState.sandboxEdges.find(e => e.from === "Sandbox_PaymentGateway" && e.to === "Sandbox_PublicFacingGroup");
  const depOk   = !!graphState.sandboxEdges.find(e => e.from === "Sandbox_PaymentGateway" && e.to === "Sandbox_LedgerDB");
  const patchOk = sandboxSG && !sandboxSG.open_ports.includes(22);
  const success = routeOk && depOk && patchOk;

  if (success) {
    log("success", "[CHAOS TWIN]", "tag-chaos", "✅ Traversal SUCCEEDED — no connectivity regression");
    await sleep(2500);
    log("success", "[CHAOS TWIN]", "tag-chaos", "Committing patch to production graph...");

    // Patch production node
    if (sgNode) { sgNode.open_ports = [443]; sgNode.is_compromised = false; }

    // Update stats — exposure is now MITIGATED
    setStat("statDrifts",     "0",        "success");
    setStat("statRisk",       "MITIGATED","success");
    setStat("statSandbox",    "VERIFIED", "success");

    await sleep(2000);

    // Destroy sandbox
    graphState.sandboxNodes = [];
    graphState.sandboxEdges = [];
    setStat("statNodes", graphState.nodes.length);
    setStat("statEdges", graphState.edges.length);

    log("success", "[CHAOS TWIN]", "tag-chaos", "🗑️  Sandbox destroyed. All clean.");
    await sleep(1500);
    log("success", "[MAIN]", "tag-init", "🎉 Audit complete. PublicFacingGroup secured — ports: [443] only.");
    setAgentStatus("ChaosTester", "done");
    setHeaderStatus("done", "AUDIT COMPLETE");
  } else {
    log("error", "[CHAOS TWIN]", "tag-chaos", "❌ Traversal FAILED — discarding sandbox, aborting.");
    graphState.sandboxNodes = [];
    graphState.sandboxEdges = [];
    setStat("statSandbox", "FAILED", "danger");
    setAgentStatus("ChaosTester", "error");
    setHeaderStatus("error", "AUDIT FAILED");
  }

  auditRunning = false;
  btn.disabled = false;
}

// ── WebSocket (Production Mode) ──────────────────────────────────
function connectWebSocket() {
  log("info", "[SYSTEM]", "tag-system", "Connecting to WebSocket Relay (ws://127.0.0.1:8000/ws)...");
  setHeaderStatus("running", "LIVE PROD STREAM");
  
  const ws = new WebSocket("ws://127.0.0.1:8000/ws");
  
  ws.onopen = () => {
    log("success", "[SYSTEM]", "tag-system", "Connected to Prod Backend.");
  };
  
  ws.onmessage = (event) => {
    try {
      const data = JSON.parse(event.data);
      const agentId = data.agent;
      
      // Update Terminal
      let tagClass = "tag-agent";
      if (data.status === "CRITICAL" || data.status === "FAILED") tagClass = "tag-chaos";
      if (data.status === "MITIGATED") tagClass = "tag-init";
      log("info", `[${agentId}]`, tagClass, data.log_msg);
      
      // Update Agent Cards
      if (agentId !== "system") {
        setAgentStatus(agentId, data.status.toLowerCase());
      }
      
      // Highlight Graph Node if provided
      if (data.target_node) {
        const node = graphState.nodes.find(n => n.name === data.target_node);
        if (node) {
            if (data.status === "CRITICAL") node.is_compromised = true;
            if (data.status === "MITIGATED") node.is_compromised = false;
        }
      }
      
    } catch(e) {
      console.error("WS Parse Error:", e);
    }
  };
  
  ws.onerror = (e) => {
    log("error", "[SYSTEM]", "tag-system", "WebSocket connection failed. Is the FastAPI server running?");
  };
}

// ── Bootstrap ────────────────────────────────────────────────────
window.addEventListener("DOMContentLoaded", () => {
  renderAgents();
  renderMockJson();
  initGraphState();
  startCanvasLoop();
  window.addEventListener("resize", drawTopology);
  
  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.get("mode") === "prod") {
    // Production Mode: Disable run button, listen to WebSockets
    const btn = document.querySelector(".btn-run");
    if(btn) {
      btn.disabled = true;
      btn.textContent = "Listening (Prod)...";
    }
    clearLogs();
    connectWebSocket();
  }
});
