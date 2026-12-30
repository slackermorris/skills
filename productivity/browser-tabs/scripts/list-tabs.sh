#!/bin/bash
# Lists the open tabs of each running Chromium browser, one per line:
#   browser <TAB> active <TAB> url <TAB> title
# "active" is "*" for the tab showing in its window, "-" otherwise.
# Usage: list-tabs.sh [text the URL or title must contain]

filter="${1:-}"

for browser in "Helium" "Google Chrome"; do
    pgrep -xq "$browser" || continue
    osascript - "$browser" <<APPLESCRIPT
on run argv
    set browserName to item 1 of argv
    set tabLines to ""
    -- Inside the tell block "tab" means the browser's tab class, not the character.
    set sep to character id 9
    tell application "$browser"
        repeat with browserWindow in windows
            set activeIndex to active tab index of browserWindow
            set tabIndex to 0
            repeat with browserTab in tabs of browserWindow
                set tabIndex to tabIndex + 1
                set activeMark to "-"
                if tabIndex is activeIndex then set activeMark to "*"
                set tabLines to tabLines & browserName & sep & activeMark & sep & (URL of browserTab) & sep & (title of browserTab) & linefeed
            end repeat
        end repeat
    end tell
    return tabLines
end run
APPLESCRIPT
done | grep -v '^$' | grep -i -F -- "$filter"
