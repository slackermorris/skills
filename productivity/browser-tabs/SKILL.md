---
name: browser-tabs
description: Read the URLs and titles of the tabs the user has open in their browser (Helium or Chrome on macOS), so they don't have to copy and paste links into the chat. Use when the user refers to their open tabs, the page they're looking at, or "the links in my browser", or asks about a set of pages, MRs, PRs, tickets or docs they have open without pasting the URLs.
---

## Browser Tabs

The user has the pages open already. This skill lists those tabs so the conversation can start from them, not from pasted links.

### Steps

#### 1. List the tabs

Run the script from this skill's folder. Pass a word to keep only the tabs whose URL or title contains it:

```bash
scripts/list-tabs.sh            # every tab
scripts/list-tabs.sh gitlab     # only tabs that mention gitlab
```

Each line is `browser`, `active`, `url`, `title`, separated by tabs. `active` is `*` for the tab showing in its window. The script exits 1 when nothing matches.

Filter by what the user named: a site, a repo, a person, a ticket key. If the filter finds nothing, list every tab before saying there are none, because the title may not carry the word the user used.

#### 2. Pick the tabs the user means

- "This page" or "what I'm looking at" is the active tab. With several windows open there are several active tabs, so say which one you took.
- "Andrew's merge requests" needs more than the tab list. Use the titles to narrow it, then check the rest with the right tool.
- Tell the user which tabs you picked, as a short list of links, so a wrong pick is easy to spot.

#### 3. Read the pages with the tool for that site

The script gives URLs and titles only. To read a page, use the tool that already has access to it: `glab` for GitLab, `gh` for GitHub, the Atlassian tools for Jira and Confluence, a web fetch for public pages.

Reading page content out of the browser needs "Allow JavaScript from Apple Events" (View > Developer). It is off by default. Leave it off, and ask the user before relying on it.

### When it fails

- **No output for a browser that is open:** macOS has not allowed the terminal to control it. The first run shows a prompt. If it was declined, the user turns it on under System Settings > Privacy & Security > Automation.
- **The user's browser is not Helium or Chrome:** add its name to the list in `scripts/list-tabs.sh`. Chromium browsers share the same AppleScript terms. Safari does not.
