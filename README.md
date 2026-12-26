# thought-web

A personal, local-first 2D spatial thought organizer with continuous semantic zoom, tactile hardware-inspired cards, local AI (Qwen via Ollama), deadline notifications, and desktop wrappers for macOS and Windows—built with **Domain-Driven Design (DDD)** and zero external Python/JS dependencies.

## Features
- **Continuous Semantic Zoom:** Zoom out to see your entire mind map at once; zoom in to smoothly reveal arbitrarily deep nested thoughts.
- **Tactile Flipping Cards:** Double-click any card to flip it and edit its title, description, **Ongoing / Finished** status, and **Deadline** directly in-place.
- **Direct Spatial Editing:** Drag branches (or `⌥ + Drag` a single node), drag the bottom-right corner grip to resize cards, press `Tab` to sprout children, `R` to reparent, `L` to cross-link, and right-click any line to untie it.
- **Undo / Redo:** Full aggregate-level Undo (`⌘Z`) and Redo (`⇧⌘Z`) persisted to disk.
- **Local AI (Qwen via Ollama):** Context-aware description drafting (`✦ Draft`) and thought expansion (`✦ Expand`) using the full ancestor, sibling, child, and cross-link context.
- **Deadline Alerts (macOS & Windows):** Automatic native notifications **1 week, 24h, 12h, and 6h** before an ongoing card's deadline expires.

## DDD Architecture
```text
src/
├── domain/          # Pure entities, value objects, ThoughtWeb aggregate root, domain services
├── application/     # Use-case facade (ThoughtWebApplicationService) & ports (Repository, Advisor, Notifier)
├── infrastructure/  # Local JSON persistence, Ollama/Qwen adapter, macOS/Windows notifiers & deadline watcher
└── presentation/    # Local HTTP REST server + 60fps HTML5 Canvas frontend
desktop/             # Desktop wrappers: macOS WKWebView (.swift) and Windows Edge/Chrome window (.pyw)
tests/               # Unit & integration tests (unittest)
```

## Running Locally
Requires **Python 3.12+** (no external packages needed):

```bash
python3 run.py      # macOS
py run.py           # Windows
```

On Windows, use `Ctrl` where the features above say `⌘`, and `Alt` for `⌥`.

### Run Unit Tests
```bash
python3 -m unittest discover -s tests -v      # macOS
py -m unittest discover -s tests -v           # Windows
```

### Optional: Local AI (Ollama + Qwen)
```bash
brew install ollama
brew services start ollama
ollama pull qwen3.5:9b
```

On Windows, install Ollama from [ollama.com/download](https://ollama.com/download), then run `ollama pull qwen3.5:9b`.

### Optional: Build Native macOS Desktop App
```bash
swiftc -O -framework Cocoa -framework WebKit desktop/ThoughtWebApp.swift \
  -o "Thought Web.app/Contents/MacOS/thought-web-desktop"
```

### Optional: Windows Desktop App
Double-click `desktop/ThoughtWebApp.pyw`. It starts the server, opens thought-web in its own window (Microsoft Edge or Google Chrome, in guest mode), and stops the server when you close the window. No build step or extra packages needed.
