"use strict";

/* GaraadHub — free AI chat & image generation.
   Text:  GET https://text.pollinations.ai/{prompt}?system=...  (Pollinations Classic, free, no key, rate-limited)
   Image: GET https://image.pollinations.ai/prompt/{prompt}?width=768&height=768&seed=...&safe=true
   Docs: https://github.com/pollinations/pollinations/blob/master/APIDOCS.md
*/

const TEXT_API = "https://text.pollinations.ai/";
const IMAGE_API = "https://image.pollinations.ai/prompt/";
const STORAGE_KEY = "garaadhub.chats.v1";
const ACTIVE_KEY = "garaadhub.activeChat.v1";
const MODE_KEY = "garaadhub.mode.v1";
const MAX_CHARS = 4000;

const MODES = {
  general: {
    label: "General",
    system:
      "You are GaraadHub, a helpful AI assistant created by Ridvvann Abdi. Answer clearly and accurately. Use markdown headings, lists and code blocks when they help."
  },
  creative: {
    label: "Creative",
    system:
      "You are GaraadHub in Creative mode, created by Ridvvann Abdi. Be imaginative, vivid and original. Offer fresh angles, stories, names and ideas. Use expressive markdown formatting."
  },
  code: {
    label: "Code",
    system:
      "You are GaraadHub in Code mode, created by Ridvvann Abdi, a full-stack developer. Act as a senior software engineer: give working code in fenced code blocks with the language name, explain briefly, note edge cases and best practices."
  },
  concise: {
    label: "Concise",
    system:
      "You are GaraadHub in Concise mode, created by Ridvvann Abdi. Answer in as few words as possible while staying complete. Prefer short bullet points. No filler, no preamble."
  }
};

const SUGGESTIONS = [
  { icon: "💡", title: "Explain simply", text: "Explain how the internet works in simple terms", prompt: "Explain how the internet works in simple terms, with a short analogy." },
  { icon: "💻", title: "Write code", text: "A JavaScript debounce function, explained", prompt: "Write a JavaScript debounce function and explain how it works, with a usage example." },
  { icon: "🚀", title: "Business idea", text: "Startup ideas for small businesses in Somalia", prompt: "Give me 5 practical startup ideas that help small businesses in Somalia, with first steps for each." },
  { icon: "✍️", title: "Write for me", text: "A professional bio for a full-stack developer", prompt: "Write a short professional bio for a full-stack web developer and certified AI engineer with a computer science degree." },
  { icon: "🖼", title: "Generate an image", text: "A futuristic city at sunset, digital art", prompt: "A futuristic coastal city at sunset, digital art, teal and purple lights, highly detailed", image: true },
  { icon: "🧠", title: "Learn AI", text: "How do large language models actually work?", prompt: "How do large language models actually work? Explain training, tokens and prediction step by step." }
];

/* ---------------- State ---------------- */
let chats = loadChats();
let activeChatId = localStorage.getItem(ACTIVE_KEY) || null;
let currentMode = MODES[localStorage.getItem(MODE_KEY)] ? localStorage.getItem(MODE_KEY) : "general";
let imageMode = false;
let generating = false;
let abortController = null;
let revealTimer = null;
let stopRequested = false;
const codeBlocks = new Map();

const $ = (id) => document.getElementById(id);
const els = {
  sidebar: $("sidebar"), scrim: $("scrim"), menuBtn: $("menuBtn"), sidebarClose: $("sidebarClose"),
  newChatBtn: $("newChatBtn"), chatSearch: $("chatSearch"), chatList: $("chatList"),
  chatListEmpty: $("chatListEmpty"), chatTitle: $("chatTitle"), statusLine: $("statusLine"),
  modeSelect: $("modeSelect"), exportBtn: $("exportBtn"), messages: $("messages"),
  promptInput: $("promptInput"), sendBtn: $("sendBtn"), stopBtn: $("stopBtn"),
  charCount: $("charCount"), chatModeBtn: $("chatModeBtn"), imageModeBtn: $("imageModeBtn"),
  composerHint: $("composerHint"), toast: $("toast")
};

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
}

function loadChats() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((c) => c && c.id && Array.isArray(c.messages)) : [];
  } catch (e) {
    return [];
  }
}

function saveChats() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(chats));
    if (activeChatId) localStorage.setItem(ACTIVE_KEY, activeChatId);
  } catch (e) {
    showToast("Storage is full — older chats may not be saved.");
  }
}

function activeChat() {
  return chats.find((c) => c.id === activeChatId) || null;
}

function createChat() {
  const chat = { id: uid(), title: "New chat", createdAt: Date.now(), updatedAt: Date.now(), messages: [] };
  chats.unshift(chat);
  activeChatId = chat.id;
  saveChats();
  return chat;
}

function ensureChat() {
  return activeChat() || createChat();
}

/* ---------------- Safe markdown ---------------- */
function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderInline(text) {
  let out = escapeHtml(text);
  out = out.replace(/`([^`\n]+)`/g, "<code>$1</code>");
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  return out;
}

function renderMarkdown(source) {
  const blocks = [];
  const withPlaceholders = String(source).replace(/```(\w*)\n?([\s\S]*?)(?:```|$)/g, (m, lang, code) => {
    const id = "cb" + uid();
    codeBlocks.set(id, code.replace(/\n$/, ""));
    blocks.push(
      '<div class="code-block"><div class="code-block-head"><span>' +
      escapeHtml(lang || "code") +
      '</span><button type="button" class="code-copy-btn" data-copy-code="' + id + '">Copy</button></div>' +
      "<pre><code>" + escapeHtml(code.replace(/\n$/, "")) + "</code></pre></div>"
    );
    return "\n\u0001" + (blocks.length - 1) + "\u0001\n";
  });

  const lines = withPlaceholders.split("\n");
  let html = "";
  let listType = null;
  let paragraph = [];

  function flushParagraph() {
    if (paragraph.length) {
      html += "<p>" + paragraph.map(renderInline).join("<br>") + "</p>";
      paragraph = [];
    }
  }
  function closeList() {
    if (listType) { html += "</" + listType + ">"; listType = null; }
  }

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    const placeholder = line.trim().match(/^\u0001(\d+)\u0001$/);
    if (placeholder) {
      flushParagraph(); closeList();
      html += blocks[Number(placeholder[1])];
      continue;
    }
    if (!line.trim()) { flushParagraph(); closeList(); continue; }

    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      flushParagraph(); closeList();
      const level = heading[1].length;
      html += "<h" + level + ">" + renderInline(heading[2]) + "</h" + level + ">";
      continue;
    }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
      flushParagraph(); closeList(); html += "<hr>"; continue;
    }
    const quote = line.match(/^\s*>\s?(.*)$/);
    if (quote) {
      flushParagraph(); closeList();
      html += "<blockquote>" + renderInline(quote[1]) + "</blockquote>";
      continue;
    }
    const ul = line.match(/^\s*[-*•]\s+(.*)$/);
    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (ul || ol) {
      flushParagraph();
      const type = ul ? "ul" : "ol";
      if (listType !== type) { closeList(); html += "<" + type + ">"; listType = type; }
      html += "<li>" + renderInline((ul || ol)[1]) + "</li>";
      continue;
    }
    closeList();
    paragraph.push(line.trim());
  }
  flushParagraph(); closeList();
  return html || "<p></p>";
}

/* ---------------- Rendering ---------------- */
function formatTime(ts) {
  try {
    return new Date(ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  } catch (e) { return ""; }
}
function formatDate(ts) {
  const d = new Date(ts);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return "Today";
  const yesterday = new Date(today.getTime() - 86400000);
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
}

function renderSidebar() {
  const query = els.chatSearch.value.trim().toLowerCase();
  const sorted = [...chats].sort((a, b) => b.updatedAt - a.updatedAt);
  const visible = sorted.filter((c) =>
    !query ||
    c.title.toLowerCase().includes(query) ||
    c.messages.some((m) => (m.content || "").toLowerCase().includes(query))
  );

  els.chatList.innerHTML = "";
  els.chatListEmpty.hidden = visible.length > 0;

  for (const chat of visible) {
    const item = document.createElement("div");
    item.className = "chat-item" + (chat.id === activeChatId ? " active" : "");
    item.setAttribute("role", "button");
    item.tabIndex = 0;
    item.setAttribute("aria-label", "Open chat: " + chat.title);

    const main = document.createElement("span");
    main.className = "chat-item-main";
    const title = document.createElement("span");
    title.className = "chat-item-title";
    title.textContent = chat.title;
    const meta = document.createElement("span");
    meta.className = "chat-item-meta";
    meta.textContent = formatDate(chat.updatedAt) + " · " + chat.messages.length + " messages";
    main.append(title, meta);

    const del = document.createElement("button");
    del.type = "button";
    del.className = "chat-delete";
    del.textContent = "🗑";
    del.setAttribute("aria-label", "Delete chat: " + chat.title);
    del.addEventListener("click", (ev) => {
      ev.stopPropagation();
      deleteChat(chat.id);
    });

    item.append(main, del);
    item.addEventListener("click", () => switchChat(chat.id));
    item.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); switchChat(chat.id); }
    });
    els.chatList.appendChild(item);
  }
}

function welcomeHtml() {
  const cards = SUGGESTIONS.map((s, i) =>
    '<button type="button" class="suggestion-card" data-suggestion="' + i + '">' +
    '<span class="s-icon" aria-hidden="true">' + s.icon + "</span>" +
    "<strong>" + escapeHtml(s.title) + "</strong>" +
    "<span>" + escapeHtml(s.text) + "</span></button>"
  ).join("");
  return (
    '<div class="welcome">' +
    '<div class="welcome-mark" aria-hidden="true">' +
    '<svg viewBox="0 0 64 64" width="38" height="38"><defs><linearGradient id="wg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2dd4bf"/><stop offset="1" stop-color="#8b5cf6"/></linearGradient></defs><path d="M32 8l5 15 15 5-15 5-5 15-5-15-15-5 15-5z" fill="url(#wg)"/><circle cx="48" cy="48" r="5" fill="#2dd4bf"/></svg></div>' +
    '<h2>How can <span class="grad">GaraadHub</span> help?</h2>' +
    "<p>Chat, write code, brainstorm ideas, or generate images — free, no account needed. " +
    "Built by Ridvvann Abdi, Full-Stack Web Developer &amp; Certified AI Engineer.</p>" +
    '<div class="suggestions">' + cards + "</div></div>"
  );
}

function messageHtml(chat, msg, index) {
  const isUser = msg.role === "user";
  const name = isUser ? "You" : "GaraadHub";
  const avatar = isUser ? "🧑" : "✦";
  let body = "";

  if (msg.type === "image") {
    if (msg.pending) {
      body =
        '<div class="image-loading" role="status">🎨 Generating your image…<br><small>Free image generation can take up to a minute.</small></div>' +
        '<p class="image-caption">Prompt: ' + escapeHtml(msg.prompt || "") + "</p>";
    } else if (msg.error) {
      body =
        '<div class="error-card"><strong>Image generation failed</strong>' +
        "<p>" + escapeHtml(msg.content) + "</p></div>";
    } else {
      body =
        '<div class="gen-image-wrap"><img class="gen-image" src="' + escapeHtml(msg.imageUrl) +
        '" alt="AI generated image: ' + escapeHtml(msg.prompt || "") + '" loading="lazy"></div>' +
        '<p class="image-caption">Prompt: ' + escapeHtml(msg.prompt || "") + "</p>";
    }
  } else if (msg.error) {
    body =
      '<div class="error-card"><strong>⚠ Offline fallback</strong>' +
      "<p>" + escapeHtml(msg.content) + "</p></div>";
  } else if (isUser) {
    body = escapeHtml(msg.content);
  } else {
    body = renderMarkdown(msg.content);
  }

  let actions = "";
  if (!msg.pending) {
    actions = '<div class="msg-actions">' +
      '<button type="button" class="msg-action-btn" data-copy-msg="' + msg.id + '">⧉ Copy</button>';
    if (msg.type === "image" && msg.imageUrl && !msg.error) {
      actions += '<button type="button" class="msg-action-btn" data-download-image="' + msg.id + '">⬇ Download image</button>';
    }
    if (!isUser && index === chat.messages.length - 1 && !generating) {
      actions += '<button type="button" class="msg-action-btn" data-regenerate="1">↻ Regenerate</button>';
    }
    if (msg.error && !generating) {
      actions += '<button type="button" class="msg-action-btn" data-retry="1">↻ Retry</button>';
    }
    actions += "</div>";
  }

  return (
    '<article class="msg ' + (isUser ? "user" : "assistant") + '" data-msg-id="' + msg.id + '">' +
    '<div class="msg-avatar" aria-hidden="true">' + avatar + "</div>" +
    '<div class="msg-body"><div class="msg-head"><span class="msg-name">' + name + "</span>" +
    '<span class="msg-time">' + formatTime(msg.ts) + "</span></div>" +
    '<div class="msg-content">' + body + "</div>" + actions + "</div></article>"
  );
}

function renderMessages(scrollToBottom) {
  const chat = activeChat();
  els.chatTitle.textContent = chat ? chat.title : "New chat";
  if (!chat || chat.messages.length === 0) {
    els.messages.innerHTML = '<div class="messages-inner">' + welcomeHtml() + "</div>";
  } else {
    els.messages.innerHTML =
      '<div class="messages-inner">' +
      chat.messages.map((m, i) => messageHtml(chat, m, i)).join("") +
      "</div>";
  }
  if (scrollToBottom !== false) {
    els.messages.scrollTop = els.messages.scrollHeight;
  }
}

function renderAll() {
  renderSidebar();
  renderMessages();
}

/* ---------------- Chat operations ---------------- */
function switchChat(id) {
  activeChatId = id;
  saveChats();
  renderAll();
  closeSidebarMobile();
  els.promptInput.focus();
}

function deleteChat(id) {
  const chat = chats.find((c) => c.id === id);
  if (!chat) return;
  if (!window.confirm('Delete "' + chat.title + '"? This cannot be undone.')) return;
  chats = chats.filter((c) => c.id !== id);
  if (activeChatId === id) {
    activeChatId = chats.length ? [...chats].sort((a, b) => b.updatedAt - a.updatedAt)[0].id : null;
  }
  saveChats();
  renderAll();
  showToast("Chat deleted.");
}

function newChat() {
  const current = activeChat();
  if (current && current.messages.length === 0) {
    els.promptInput.focus();
    closeSidebarMobile();
    return;
  }
  createChat();
  renderAll();
  closeSidebarMobile();
  els.promptInput.focus();
}

function setStatus(text) {
  els.statusLine.textContent = text;
}

let toastTimer = null;
function showToast(text) {
  els.toast.textContent = text;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { els.toast.hidden = true; }, 2600);
}

async function copyText(text, label) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(label || "Copied to clipboard.");
  } catch (e) {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); showToast(label || "Copied to clipboard."); }
    catch (err) { showToast("Copy failed — select the text manually."); }
    ta.remove();
  }
}

function exportChat() {
  const chat = activeChat();
  if (!chat || chat.messages.length === 0) {
    showToast("Nothing to export yet — send a message first.");
    return;
  }
  const lines = [
    "# " + chat.title,
    "",
    "_Exported from GaraadHub by Ridvvann Abdi · " + new Date().toLocaleString() + "_",
    ""
  ];
  for (const m of chat.messages) {
    lines.push("## " + (m.role === "user" ? "You" : "GaraadHub") + " · " + new Date(m.ts).toLocaleString(), "");
    if (m.type === "image" && m.imageUrl) {
      lines.push("![Generated image](" + m.imageUrl + ")", "", "Prompt: " + (m.prompt || ""), "");
    } else {
      lines.push(m.content || "", "");
    }
  }
  const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = chat.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "garaadhub-chat";
  a.download += ".md";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  showToast("Conversation exported as Markdown.");
}

/* ---------------- Generation ---------------- */
function setGenerating(on) {
  generating = on;
  els.sendBtn.disabled = on;
  els.stopBtn.hidden = !on;
  setStatus(on ? (imageMode ? "Generating image…" : "GaraadHub is thinking…") : "Free tier · no account needed");
}

function buildPrompt(chat) {
  // Send recent context so follow-ups make sense, capped for the free endpoint.
  const recent = chat.messages
    .filter((m) => m.type !== "image" && !m.error && !m.pending)
    .slice(-10);
  const transcript = recent
    .map((m) => (m.role === "user" ? "User: " : "GaraadHub: ") + m.content)
    .join("\n\n");
  const capped = transcript.length > 6000 ? transcript.slice(-6000) : transcript;
  return capped + "\n\nGaraadHub:";
}

async function fetchTextReply(chat) {
  abortController = new AbortController();
  const prompt = buildPrompt(chat);
  const url = TEXT_API + encodeURIComponent(prompt) +
    "?system=" + encodeURIComponent(MODES[currentMode].system);
  const response = await fetch(url, { signal: abortController.signal });
  const text = (await response.text()).trim();
  if (!response.ok) {
    const err = new Error(text || ("HTTP " + response.status));
    err.status = response.status;
    err.retryAfter = response.headers.get("Retry-After");
    throw err;
  }
  if (!text) throw new Error("Empty response from the AI service.");
  return text;
}

function fallbackMessage(err) {
  if (err && err.status === 402) {
    const wait = err.retryAfter ? " Try again in about " + err.retryAfter + " seconds." : " Free requests are spaced out — wait about 45 seconds and retry.";
    return "The free AI service rate limit was reached, so no AI answer was generated." + wait +
      " Your message is saved in this chat — press Retry when you're ready.";
  }
  return "The free AI service couldn't be reached, so no AI answer was generated. " +
    "Check your connection and press Retry. Your message is saved in this chat.";
}

function revealText(chat, msg, fullText) {
  return new Promise((resolve) => {
    const words = fullText.split(/(\s+)/);
    let i = 0;
    msg.content = "";
    const step = () => {
      if (stopRequested) {
        msg.content = words.slice(0, i).join("") + (i < words.length ? "\n\n_Stopped._" : "");
        finish();
        return;
      }
      i = Math.min(words.length, i + 4);
      msg.content = words.slice(0, i).join("");
      if (chat.id === activeChatId) renderMessages();
      if (i >= words.length) { finish(); return; }
      revealTimer = setTimeout(step, 24);
    };
    const finish = () => {
      clearTimeout(revealTimer);
      revealTimer = null;
      chat.updatedAt = Date.now();
      saveChats();
      resolve();
    };
    step();
  });
}

async function generateReply(chat) {
  setGenerating(true);
  stopRequested = false;

  const thinking = {
    id: uid(), role: "assistant", type: "text", ts: Date.now(), pending: true,
    content: ""
  };
  chat.messages.push(thinking);
  renderAll();

  // Replace the pending bubble content with typing dots via direct DOM patch.
  const patchThinking = () => {
    const el = els.messages.querySelector('[data-msg-id="' + thinking.id + '"] .msg-content');
    if (el) {
      el.innerHTML = '<span class="typing" aria-label="GaraadHub is typing"><i></i><i></i><i></i></span>' +
        '<span class="thinking-label">' + MODES[currentMode].label + " mode…</span>";
    }
  };
  patchThinking();

  try {
    const reply = await fetchTextReply(chat);
    thinking.pending = false;
    await revealText(chat, thinking, reply);
  } catch (err) {
    thinking.pending = false;
    if (err && err.name === "AbortError") {
      thinking.content = "_Generation stopped._";
    } else {
      thinking.error = true;
      thinking.content = fallbackMessage(err);
    }
    chat.updatedAt = Date.now();
    saveChats();
  } finally {
    abortController = null;
    setGenerating(false);
    renderAll();
  }
}

async function generateImage(chat, prompt) {
  setGenerating(true);
  stopRequested = false;
  const seed = Math.floor(Math.random() * 1000000);
  const imageUrl = IMAGE_API + encodeURIComponent(prompt) +
    "?width=768&height=768&seed=" + seed + "&safe=true";
  const msg = {
    id: uid(), role: "assistant", type: "image", ts: Date.now(),
    prompt: prompt, imageUrl: imageUrl, content: "", pending: true
  };
  chat.messages.push(msg);
  chat.updatedAt = Date.now();
  saveChats();
  renderAll();

  const loaded = await new Promise((resolve) => {
    const img = new Image();
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      clearInterval(stopPoll);
      resolve(ok);
    };
    const timeout = setTimeout(() => finish(false), 120000);
    const stopPoll = setInterval(() => { if (stopRequested) finish(false); }, 250);
    img.onload = () => finish(true);
    img.onerror = () => finish(false);
    img.src = imageUrl;
  });

  msg.pending = false;
  if (!loaded || stopRequested) {
    msg.error = true;
    msg.content = stopRequested
      ? "Image generation was stopped before it finished. Press Retry to try again."
      : "The free image service couldn't generate this image (it may be rate-limited — free images are spaced out). Wait a moment and press Retry.";
  }
  chat.updatedAt = Date.now();
  saveChats();
  setGenerating(false);
  renderAll();
}

async function sendMessage(rawText, forceImage) {
  const text = (rawText != null ? rawText : els.promptInput.value).trim();
  if (!text || generating) return;

  const chat = ensureChat();
  const useImage = forceImage != null ? forceImage : imageMode;

  chat.messages.push({ id: uid(), role: "user", type: "text", content: text, ts: Date.now() });
  if (chat.messages.filter((m) => m.role === "user").length === 1) {
    chat.title = (useImage ? "🖼 " : "") + text.slice(0, 48) + (text.length > 48 ? "…" : "");
  }
  chat.updatedAt = Date.now();
  saveChats();

  els.promptInput.value = "";
  autoResize();
  updateCharCount();
  renderAll();

  if (useImage) {
    await generateImage(chat, text);
  } else {
    await generateReply(chat);
  }
  els.promptInput.focus();
}

async function regenerate() {
  const chat = activeChat();
  if (!chat || generating) return;
  const lastUserIndex = [...chat.messages].map((m) => m.role).lastIndexOf("user");
  if (lastUserIndex === -1) return;
  const lastUser = chat.messages[lastUserIndex];
  const wasImage = chat.messages.slice(lastUserIndex + 1).some((m) => m.type === "image");
  chat.messages = chat.messages.slice(0, lastUserIndex + 1);
  chat.updatedAt = Date.now();
  saveChats();
  renderAll();
  if (wasImage) await generateImage(chat, lastUser.content);
  else await generateReply(chat);
}

function stopGeneration() {
  stopRequested = true;
  if (abortController) abortController.abort();
  showToast("Stopping…");
}

/* ---------------- Composer ---------------- */
function autoResize() {
  const ta = els.promptInput;
  ta.style.height = "auto";
  ta.style.height = Math.min(ta.scrollHeight, 190) + "px";
}
function updateCharCount() {
  els.charCount.textContent = els.promptInput.value.length + " / " + MAX_CHARS;
}
function setImageMode(on) {
  imageMode = on;
  els.chatModeBtn.classList.toggle("active", !on);
  els.imageModeBtn.classList.toggle("active", on);
  els.chatModeBtn.setAttribute("aria-pressed", String(!on));
  els.imageModeBtn.setAttribute("aria-pressed", String(on));
  els.promptInput.placeholder = on
    ? "Describe the image you want GaraadHub to create…"
    : "Message GaraadHub…";
  els.composerHint.textContent = on
    ? "Image mode: your prompt becomes a free AI-generated image."
    : "Ask anything — answers come from a free AI service.";
}

/* ---------------- Sidebar (mobile) ---------------- */
function openSidebarMobile() {
  els.sidebar.classList.add("open");
  els.scrim.hidden = false;
  els.menuBtn.setAttribute("aria-expanded", "true");
}
function closeSidebarMobile() {
  els.sidebar.classList.remove("open");
  els.scrim.hidden = true;
  els.menuBtn.setAttribute("aria-expanded", "false");
}

/* ---------------- Events ---------------- */
els.newChatBtn.addEventListener("click", newChat);
els.chatSearch.addEventListener("input", renderSidebar);
els.exportBtn.addEventListener("click", exportChat);
els.menuBtn.addEventListener("click", openSidebarMobile);
els.sidebarClose.addEventListener("click", closeSidebarMobile);
els.scrim.addEventListener("click", closeSidebarMobile);
els.sendBtn.addEventListener("click", () => sendMessage());
els.stopBtn.addEventListener("click", stopGeneration);
els.chatModeBtn.addEventListener("click", () => setImageMode(false));
els.imageModeBtn.addEventListener("click", () => setImageMode(true));

els.modeSelect.value = currentMode;
els.modeSelect.addEventListener("change", () => {
  currentMode = els.modeSelect.value;
  localStorage.setItem(MODE_KEY, currentMode);
  showToast(MODES[currentMode].label + " mode on.");
  els.promptInput.focus();
});

els.promptInput.addEventListener("input", () => { autoResize(); updateCharCount(); });
els.promptInput.addEventListener("keydown", (ev) => {
  if (ev.key === "Enter" && !ev.shiftKey) {
    ev.preventDefault();
    sendMessage();
  }
});

els.messages.addEventListener("click", async (ev) => {
  const suggestion = ev.target.closest("[data-suggestion]");
  if (suggestion) {
    const s = SUGGESTIONS[Number(suggestion.getAttribute("data-suggestion"))];
    if (s) sendMessage(s.prompt, !!s.image);
    return;
  }
  const copyCode = ev.target.closest("[data-copy-code]");
  if (copyCode) {
    copyText(codeBlocks.get(copyCode.getAttribute("data-copy-code")) || "", "Code copied.");
    return;
  }
  const copyMsg = ev.target.closest("[data-copy-msg]");
  if (copyMsg) {
    const chat = activeChat();
    const msg = chat && chat.messages.find((m) => m.id === copyMsg.getAttribute("data-copy-msg"));
    if (msg) copyText(msg.type === "image" ? (msg.imageUrl || msg.prompt || "") : msg.content, "Message copied.");
    return;
  }
  const download = ev.target.closest("[data-download-image]");
  if (download) {
    const chat = activeChat();
    const msg = chat && chat.messages.find((m) => m.id === download.getAttribute("data-download-image"));
    if (msg && msg.imageUrl) {
      try {
        const res = await fetch(msg.imageUrl);
        if (!res.ok) throw new Error("HTTP " + res.status);
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "garaadhub-image-" + msg.id + ".jpg";
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        showToast("Image download started.");
      } catch (e) {
        window.open(msg.imageUrl, "_blank", "noopener");
        showToast("Opened the image in a new tab — save it from there.");
      }
    }
    return;
  }
  if (ev.target.closest("[data-regenerate]") || ev.target.closest("[data-retry]")) {
    regenerate();
  }
});

document.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape") closeSidebarMobile();
});

/* ---------------- Init ---------------- */
if (!activeChat()) {
  activeChatId = chats.length ? [...chats].sort((a, b) => b.updatedAt - a.updatedAt)[0].id : null;
}
setImageMode(false);
updateCharCount();
autoResize();
renderAll();
els.promptInput.focus();
