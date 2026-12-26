# \# MultiColor Launcher

# 

# A free, open-source (GPL-3.0) all-in-one Minecraft launcher for Windows, developed by \*\*IEB Studio\*\*.

# 

# \## Features

# 

# \- \*\*All-in-One Editions\*\*: Launch \*\*Minecraft: Java Edition\*\*, \*\*Bedrock Edition\*\*, and \*\*Minecraft Preview\*\* from a single interface \*(Education Edition coming soon)\*.

# \- \*\*Full Modloader Support\*\*: Create and manage instances for \*\*Vanilla\*\*, \*\*Fabric\*\*, \*\*Forge\*\*, \*\*NeoForge\*\*, \*\*Quilt\*\*, and \*\*OptiFine\*\* — from legacy versions like `1.8.9` up to `26.x` releases and snapshots.

# \- \*\*Automatic Java Management\*\*: Automatically downloads and configures the appropriate Eclipse Adoptium Java runtime (`Java 8` – `25`) per Minecraft version.

# \- \*\*Multi-Account Authentication\*\*: Sign in with \*\*Microsoft\*\*, \*\*ely.by\*\* (OAuth2), or \*\*Offline\*\* accounts.

# \- \*\*Built-in Content Browser\*\*:

# &#x20; - Browse and install \*\*Mods\*\*, \*\*Shaders\*\*, \*\*Texture Packs\*\*, \*\*Datapacks\*\*, and \*\*Modpacks (`.mrpack`)\*\* via Modrinth with automatic dependency resolution.

# &#x20; - Browse and install \*\*Maps / Worlds\*\* via CurseForge directly into your instance's `saves/` folder.

# &#x20; - View formatted project descriptions, screenshot galleries with fullscreen lightbox, version/loader filters, and toggle installed mods on/off (`.jar.deactivate`) without deleting them.

# \- \*\*AI Crash Analyzer \& Assistant\*\*: Built-in Groq-powered AI assistant that automatically analyzes crash logs and helps resolve configuration or runtime issues.

# \- \*\*Customization\*\*: 16 built-in themes (including a live Custom theme editor) and multi-language support.

# 

# \## Installation (Windows)

# 

# 1\. Go to the \[Releases](../../releases) page.

# 2\. Download `MultiColor Launcher Setup 1.0.0.exe`.

# 3\. Run the installer and follow the setup wizard.

# 

# \## Development

# 

# \### Prerequisites

# 

# \- Node.js 18+

# \- npm

# 

# \### Setup \& Build

# 

# ```bash

# \# Install dependencies

# npm install

# 

# \# Run in development mode

# npm run dev

# 

# \# Build production bundle

# npm run build

# 

# \# Build Windows NSIS installer (outputs to dist/)

# npm run dist:win

# ```

# 

# \## Tech Stack

# 

# \- \*\*Desktop\*\*: Electron, `electron-vite`, `electron-builder`

# \- \*\*Frontend\*\*: React, TypeScript

# \- \*\*APIs\*\*: Mojang Piston Meta, Adoptium API, Modrinth API v2, CurseForge API, Groq API

# 

# \## License

# 

# Licensed under the \[GNU General Public License v3.0](LICENSE).

