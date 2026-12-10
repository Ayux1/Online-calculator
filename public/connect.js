
(() => {
  const $ = id => document.getElementById(id);

  let ws = null;
  let timer = null;
  let retryTimer = null;
  let connectionTimer = null;
  let activeCode = "";
  let retries = 0;
  let creating = false;
  let lastSent = "";

  const MAX_RETRIES = 5;

  const status = message => {
    $("connectStatus").textContent = message;
  };

  function clearTimers() {
    clearTimeout(timer);
    clearTimeout(retryTimer);
    clearTimeout(connectionTimer);
  }

  function send(force = false) {
    if (ws?.readyState !== WebSocket.OPEN) return;

    const payload = JSON.stringify({
      type: "state",
      expression: $("expressionDisplay")
        .textContent.trim().slice(0, 500),
      result: $("resultDisplay")
        .textContent.trim().slice(0, 100)
    });

    if (!force && payload === lastSent) return;

    ws.send(payload);
    lastSent = payload;
  }

  function scheduleSync() {
    clearTimeout(timer);
    timer = setTimeout(() => send(), 150);
  }

  const observer = new MutationObserver(scheduleSync);

  ["expressionDisplay", "resultDisplay"].forEach(id => {
    observer.observe($(id), {
      childList: true,
      characterData: true,
      subtree: true
    });
  });

  function resetPartner() {
    $("peerExpr").textContent = "Waiting…";
    $("peerResult").textContent = "—";
  }

  function leave() {
    clearTimers();

    activeCode = "";
    retries = 0;
    lastSent = "";

    const old = ws;
    ws = null;

    if (old) old.close();

    resetPartner();
    $("partner").hidden = true;

    status("Not connected");
  }

  function connect(code) {
    clearTimers();

    const old = ws;
    ws = null;

    if (old) old.close();

    lastSent = "";

    const protocol =
      location.protocol === "https:" ? "wss:" : "ws:";

    const socket = new WebSocket(
      protocol + "//" + location.host +
      "/api/room/" + code
    );

    ws = socket;

    status("Connecting to NEXUS…");

    connectionTimer = setTimeout(() => {
      if (
        ws === socket &&
        socket.readyState === WebSocket.CONNECTING
      ) {
        socket.close();
      }
    }, 10000);

    socket.onopen = () => {
      if (ws !== socket) return;

      clearTimeout(connectionTimer);

      $("partner").hidden = false;

      status("Connected — waiting for partner");

      send(true);
    };

    socket.onmessage = event => {
      if (ws !== socket) return;

      let message;

      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }

      if (!message) return;

      if (message.type === "ready") {
        retries = 0;
      }

      if (message.type === "count") {
        if (message.count === 2) {
          status("LIVE — 2 participants connected");

          clearTimeout(timer);
          timer = setTimeout(() => send(true), 150);
        } else {
          status("Waiting for partner…");
          resetPartner();
        }
      }

      if (
        message.type === "state" &&
        typeof message.data?.expression === "string" &&
        typeof message.data?.result === "string"
      ) {
        $("peerExpr").textContent =
          message.data.expression;

        $("peerResult").textContent =
          message.data.result;
      }
    };

    socket.onclose = event => {
      if (ws !== socket) return;

      clearTimers();
      ws = null;

      if (event.code === 4000) {
        activeCode = "";
        $("partner").hidden = true;
        resetPartner();

        status("Room expired. Create a new room.");
        return;
      }

      if (!activeCode) return;

      if (retries >= MAX_RETRIES) {
        $("partner").hidden = true;
        resetPartner();

        status(
          "Unable to connect. Room may be full, expired or unavailable."
        );

        activeCode = "";
        return;
      }

      retries++;

      const delay = Math.min(
        1000 * Math.pow(2, retries - 1),
        15000
      );

      status(
        "Reconnecting… (" +
        retries + "/" + MAX_RETRIES + ")"
      );

      retryTimer = setTimeout(() => {
        if (activeCode === code) connect(code);
      }, delay);
    };

    socket.onerror = () => {
      if (ws === socket) {
        status("Connection interrupted…");
      }
    };
  }

  function join(code) {
    code = code.trim().toLowerCase();

    if (!/^[a-f0-9]{32}$/.test(code)) {
      status("Enter a valid room code.");
      return;
    }

    leave();

    activeCode = code;
    $("roomCode").value = code;

    connect(code);
  }

  $("createRoom").onclick = async () => {
    if (creating) return;

    creating = true;
    $("createRoom").disabled = true;

    status("Creating private room…");

    try {
      const response = await fetch("/api/room", {
        method: "POST",
        cache: "no-store"
      });

      if (!response.ok) throw new Error();

      const data = await response.json();

      join(data.code);
    } catch {
      status("Room service unavailable. Try again.");
    } finally {
      creating = false;
      $("createRoom").disabled = false;
    }
  };

  $("joinRoom").onclick = () => {
    join($("roomCode").value);
  };

  $("leaveRoom").onclick = leave;

  $("copyRoom").onclick = async () => {
    const code = $("roomCode").value.trim();

    if (!/^[a-f0-9]{32}$/.test(code)) {
      status("Create or join a room first.");
      return;
    }

    try {
      await navigator.clipboard.writeText(code);
      status("Room code copied. Share with your partner.");
    } catch {
      $("roomCode").select();
      status("Copy the selected room code manually.");
    }
  };

  window.addEventListener("online", () => {
    if (activeCode && !ws) {
      retries = 0;
      connect(activeCode);
    }
  });

  window.addEventListener("pagehide", leave);
})();
