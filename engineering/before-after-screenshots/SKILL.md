---
name: before-after-screenshots
description: Capture before and after screenshots of UI changes from the running app with terminal-browser, and stitch each pair into one side-by-side image. Works for changes on the current branch, whoever made them. Use when the user asks for before and after screenshots, a visual comparison of a UI change, screenshots to show what a branch, commit or MR changed on screen, or images to attach to an MR or PR.
---

## Before and After Screenshots

A diff shows what the code changed. A side-by-side image shows what the person sees. This skill takes the screens a change touched, captures each one before and after the change at the same size and in the same state, and stitches each pair into one image.

The "after" is the current branch. The "before" is the same app at the commit the branch started from. One capture script runs against both, so the only difference between the two images is the change.

Everything runs through `terminal-browser action -- <command>`, the agent-browser compatible CLI for the browser open in the user's terminal. `terminal-browser action -- --help` lists every command. Do not pass `--help` to a single command such as `open`: it runs the command. The browser is the user's own pane, so they watch every step.

`action -- open <url>` always opens a new tab, and a new tab starts at the pane's size. To load a page in the current tab, which keeps the viewport you set, use `action -- eval "location.assign('<url>'); 'ok'"`. Use `open` only for the stitching page in step 5, and close that tab when you are done.

### Steps

#### 1. Work out which screens to capture

Read the diff for the change (`git diff <base>...HEAD --stat`, then the files). For each changed file, name the screen and the state that shows it:

-   the URL of the screen
-   what must be true to see the change: a tab, an open modal, a typed value, a colour mode
-   one stable element to wait for, such as a test id

A change in a shared component shows on every screen that uses it. Pick the screens the user cares about, and say which ones you picked.

If the user named the screens or the changes, use those. If you cannot work out how to reach a screen, ask for its URL.

A state the test data cannot reach, such as an error the backend only sends in rare cases or a record with a field missing, is still a shot. Plan to stub the API response for it (see **Stub a state the data cannot reach** in step 3). Do not drop it from the list.

Before you capture anything, ask the user where to save the finished images, unless they already said. Suggest a folder, and say that the working files stay in the session scratchpad.

**Done when** you have a list of shots, each with a URL, a state, an element to wait for, and a short name, and you know where the user wants the images.

#### 2. Open the app in terminal-browser

-   Run `terminal-browser ls`. If no browser is open in this terminal tab, open one beside the conversation: `terminal-browser open <url> --split right`.
-   Find the dev server's real URL. Check `https` as well as `http`. A port that listens but refuses `http` is often serving `https`.
-   Use a phone viewport, `set viewport 390 844 2`, unless the change is about desktop. It holds while you navigate in the same tab. Screenshots come out at this size, at 2x for sharp images.
-   Log in with the repo's documented test account: `snapshot -i` to find the fields, then `fill` and `click` by ref. Navigate to one of the screens and confirm it shows real data.
-   Match the setup the comparison needs: colour mode (`set media dark`), locale, a particular account.

**Done when** the browser is logged in and showing one of the target screens at the right size.

#### 3. Write one capture script

Write a shell script in the session scratchpad, outside the repo, so `git switch` in step 4 cannot touch it. It takes the output folder as its only argument.

```sh
#!/bin/sh
set -e
OUT=$1
BASE='https://localhost:9000/some/base/path'
tb() { terminal-browser action -- "$@"; }
mkdir -p "$OUT"

open_screen() { # path, element to wait for
    tb eval "location.assign('$BASE$1'); 'ok'" # same tab; `open` would add a tab
    tb wait "$2"
    tb wait 1500 # let images and fonts settle
}
shot() { tb screenshot "$OUT/$1.png"; }

tb set viewport 390 844 2
tb network unroute

open_screen /settings '[data-testid="settings-heading"]'
shot settings

# A state that needs interaction: act, wait, shoot, then undo.
tb find testid open-modal click
tb wait '[data-testid="modal-input"]'
shot settings-modal
echo "inputType: $(tb get attr type '[data-testid="modal-input"]')"
tb find role button click --name Close
```

Rules that keep the two runs comparable:

-   Use selectors that exist both before and after the change: test ids, roles or text. Snapshot refs (`@e14`) change between page loads, so keep them out of the script. If an element is new, guard it: `if [ "$(tb get count '<sel>')" != 0 ]; then …; fi`.
-   Close every modal with its own button before moving on. An open modal hides the rest of the page from role and text selectors.
-   Do not submit forms or save data. Stop at the state you need. The one exception is a submit whose request you stub, as described below, so it never reaches the backend.
-   Print attribute values for anything a screenshot cannot show (`get attr`, `get value`, `eval`).
-   Wait for a form to finish loading its initial values before you type into it. Otherwise the value can land twice and the submit button stays disabled. `fill` clears the field before typing.
-   To capture one element instead of the viewport, pass a selector: `tb screenshot '<sel>' "$OUT/<name>.png"`. For a long page, `--full`.

##### Stub a state the data cannot reach

When the test account cannot show a state, stub the API response with `network route` instead of skipping the shot. The text and layout on screen are still the real code. Only the data is fake.

-   **To change a read**, load the screen once, then find the real response with `network requests --filter <path>` and read its body with `network request <id>`. Edit the JSON, serve it with `network route '<url pattern>' --body '<json>'`, and load the screen again.
-   **To show an error from a save**, note that a route answers every method on the URLs it matches. If the save shares its URL with a read, load the screen first so its data is already in place, add the route just before you submit, then `network unroute` straight after. Print a line saying the stub ran, so you know the request never reached the backend.
-   Start the script with `tb network unroute`, and unroute after each stubbed shot. A failed run leaves its routes in place for the next one.
-   Read the response type from the repo's API types, so the stub has the shape the code expects.
-   Put "(API response stubbed)" in the stitched image's title, and tell the user which shots used a stub.

```sh
# Read: the real response, edited
tb network requests --clear
open_screen /preferences '[data-testid="preferences-heading"]'
tb network requests --filter /preferences --method GET   # note the request id
tb network request <id>                                  # copy the body, edit it
tb network route '**/preferences' --body '{"type":"preferences","address":null}'
open_screen /preferences '[data-testid="preferences-heading"]'
shot preferences-no-address
tb network unroute

# Save: an error the backend rarely sends
tb network route '**/api/holder/*' --body '{"type":"stop_traded_error"}'
tb find role button click --name Save
echo 'stub ran: holder save'
shot holder-stop-traded-error
tb network unroute
```

**Done when** the script runs end to end on the current branch and every "after" image exists. Look at two or three of them.

#### 4. Capture the before

1. Confirm the working tree is clean. If it is not, stop and ask. Never stash or discard the user's work to get a "before".
2. Find the commit the change started from: `git merge-base origin/<default> HEAD`, or the parent of the commit in question.
3. `git switch --detach <that commit>`.
4. Wait for the dev server to rebuild. Reload a screen and confirm it really is the old code, for example a new element is absent.
5. Run the same script with the output folder set to `shots/before`. Keep the file names the same, so the pairs line up.
6. `git switch <branch>` straight away. Confirm the branch name and a clean tree.

Tell the user that their dev server rebuilt twice, and that the browser pane showed the old code while the "before" ran.

If the change is not committed yet, capture the "before" first from a clean checkout of the base, or ask the user to commit. Do not guess.

**Done when** `shots/before` and `shots/after` hold the same file names, and you are back on the original branch.

#### 5. Stitch each pair into one image

ImageMagick is often missing, and a hook can block `python -c` and local HTTP servers. Let the browser do the stitching.

1. Write `shots/index.html` with a shell heredoc. For each pair, one block with an `id`, a title, a "Before" and an "After" label, and two `<img>` tags pointing at `before/<name>.png` and `after/<name>.png`:

    ```html
    <div class="pair" id="settings" style="display:inline-block;padding:24px;background:#f3f3f5">
        <div style="font-size:18px;font-weight:600;margin-bottom:16px">Settings: row spacing</div>
        <div style="display:flex;gap:24px">
            <div>
                <div>BEFORE</div>
                <img src="before/settings.png" style="width:390px;border:1px solid #d0d0d6;border-radius:8px" />
            </div>
            <div>
                <div>AFTER</div>
                <img src="after/settings.png" style="width:390px;border:1px solid #d0d0d6;border-radius:8px" />
            </div>
        </div>
    </div>
    ```

2. Open the page in a new tab: `terminal-browser action -- open file://<abs path>/shots/index.html`. The browser blocks a `file://` page from an https page, so `location.assign` does not work here. Then widen the new tab for two images at retina scale: `set viewport 1000 1400 2`, then `reload`. Check `eval "innerWidth"` before you shoot. A block wider than the viewport comes out clipped.
3. Check every image loaded: `eval "[...document.images].every(i => i.naturalWidth > 0)"` must print `true`.
4. Screenshot each block: `screenshot '#<id>' shots/side-by-side/<id>.png`.
5. Look at the stitched images. Each one must show the change it is named for. If a pair looks identical, the "before" run probably captured new code. Go back to step 4.

**Done when** `shots/side-by-side` has one image per pair, and you have looked at them.

#### 6. Name the images and hand them over

-   Name each file for what it shows, in words the reader will recognize: the commit title, or the reviewer's feedback when the change answers one. Leave out `?` and other characters that break uploads.
-   When one image shows two changes, save it under both names. When one change covers several screens, end the name with the screen.
-   Copy the stitched images to the folder the user chose in step 1. Check it first, and do not overwrite a file that is already there without asking.
-   Open that folder for the user (`open <path>`), and give the full paths.
-   Close the stitching tab with `terminal-browser action -- tab close`, which leaves the user on the app tab. Run `terminal-browser ls` and check that no other tab was added. Then run `terminal-browser action done` to clear the indicator that you are driving the tab. The phone viewport stays on the app tab; tell the user, and that reopening the pane restores its own size.
-   Remove the capture scripts. Keep the images.

Report what each image shows, which images you looked at, and anything you could not capture.

**Done when** the user has the folder open and knows what is in it.

### What a desktop browser cannot show

An on-screen keyboard, a native control, or a layout that only breaks with the keyboard open cannot be captured here. Do not fake it. Read the attribute that drives the behaviour (`inputmode`, `type`, `autocomplete`), report its before and after values, and say that a real device is the only proof.

Dev-build extras, such as a devtools toggle floating in a corner, will appear in the shots. Say what they are.

### Attaching the images to an MR or PR

Do this only when the user asks.

-   GitLab: `glab api --method POST projects/:id/uploads --form "file=@<path>" | jq -r .markdown` returns the image tag to paste into a comment or the description.
-   If that returns `insufficient_granular_scope`, the token lacks the **Markdown Upload: Create** project permission. This is a deliberate limit. Tell the user, and do not host the image somewhere else or commit it to the repo.
-   For an inline comment, anchor it on the line that made the change, and post after the final push.
