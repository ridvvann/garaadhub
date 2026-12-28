# GaraadHub ✦

From *garaad*, Somali for "wisdom / intelligence".

**Free AI chat & image generation — no account, no API key, no paywall.**

GaraadHub is an original AI chat platform inspired by modern AI chat interfaces, built by
**Ridvvann Abdi**, Full-Stack Web Developer & Certified AI Engineer (Computer Science degree holder).

🌐 Portfolio: [portfolio.geessitech.xyz](https://portfolio.geessitech.xyz/)

## Features

- 💬 **AI chat** with conversation history saved in your browser (localStorage)
- 🗂 **Sidebar** — new chat, switch, search, and delete conversations
- 🎛 **Modes** — General, Creative, Code, and Concise, each with its own system prompt
- 🖼 **Image generation** — describe an image and GaraadHub creates it, with download
- ✨ **Streaming-style replies** with stop and regenerate controls
- 📝 **Safe markdown rendering** — headings, lists, bold, inline code, and code blocks with copy buttons (HTML is escaped, so model/user text can't inject markup)
- ⧉ **Copy any message** and **export conversations** as `.md` files
- 💡 **Suggestion cards** to get started in one tap
- 📱 **Responsive dark UI** with a collapsible sidebar on mobile
- ♿ Accessible labels, keyboard support (Enter to send, Shift+Enter for a new line), character count, auto-resizing composer
- ⚠ **Honest offline fallback** — if the free AI service is unreachable or rate-limited, GaraadHub says so clearly instead of faking an answer, with a one-tap retry

## How it works

Plain HTML, CSS, and JavaScript — no build step, no framework, no backend.

AI responses use the free [Pollinations Classic API](https://github.com/pollinations/pollinations/blob/master/APIDOCS.md),
which needs no signup or API key:

- Text: `GET https://text.pollinations.ai/{prompt}?system={system prompt}`
- Images: `GET https://image.pollinations.ai/prompt/{prompt}?width=768&height=768&seed={seed}&safe=true`

The free tier is rate-limited per IP (requests are spaced out, with a daily text cap),
so occasional waits or retries are normal. For higher limits, Pollinations offers keys
at [enter.pollinations.ai](https://enter.pollinations.ai).

Chat history never leaves your device — it's stored only in your browser's localStorage.
Prompts are sent to the Pollinations API to generate replies and images.

## Run locally

Open `index.html` in a browser, or serve the folder:

```bash
npx serve .
# or
python3 -m http.server 8000
```

## Deploy to Netlify

This repo is Netlify-ready (`netlify.toml` included, publish directory = project root):

1. Push this folder to GitHub.
2. In Netlify: **Add new site → Import an existing project → GitHub**, pick the repo.
3. Build command: *(leave empty)* · Publish directory: `.`
4. Deploy. Done — no environment variables needed.

## Tech stack

HTML5 · CSS3 · Vanilla JavaScript · Pollinations AI API · Netlify

## Author

**Ridvvann Abdi** — Full-Stack Web Developer & Certified AI Engineer
[portfolio.geessitech.xyz](https://portfolio.geessitech.xyz/) · [@ridvvann on GitHub](https://github.com/ridvvann)
