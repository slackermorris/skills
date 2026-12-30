---
name: mcphee-rise
description: Revise a block of writing using John McPhee's Draft No. 4 principles, explain each change, and copy the revised text to the clipboard
disable-model-invocation: true
---

## McPhee Rise

Revise a block of writing the way John McPhee describes in "Draft No. 4" (The New Yorker, 29 April 2013), then report every change and the principle behind it. The revised text is copied to the clipboard so it can be pasted straight back.

### Input

Revise: $ARGUMENTS

If `$ARGUMENTS` is a file path, read the file and revise its contents. If it is empty, use the most recent block of writing the user shared in the conversation. If there is none, ask for it and stop.

### Principles

1. **Revision is the work.** Treat the input as a draft to improve, not a finished piece to approve. "The way to do a piece of writing is three or four times over, never once."
2. **Box the words.** Mark every word or phrase that is not quite right, and every word that is fine but offers an opportunity for a better one. Revisit each box.
3. **Dictionary, not thesaurus.** For each boxed word, think about its dictionary definition, not its synonyms. The definition often holds the plainer, more exact word, and sometimes the idea the sentence was reaching for. A thesaurus leads to "a polysyllabic and fuzzy word when a simple and clear one is better."
4. **No indirection.** Don't slide facts in sideways and expect the reader to gather them. "If you are introducing something, introduce it." Say who, what and where the first time a person, tool or idea appears.
5. **Exactness at small scale.** Fix ambiguity even when it seems like nitpicking: "the other five people" and "the five other people" mean different things.
6. **Write for the ear.** Read each sentence as if aloud. Vary length: short sentences for the turns, longer ones for explanation. Remove "the tin horns and radio static."
7. **Rewrite around ugly forms.** If a rule produces something awkward, restructure the sentence rather than accept it.
8. **Structure that builds.** Each paragraph should earn the next. If the order fights the argument, reorder it.
9. **The piece is the writer's.** Keep their voice, person, tense, register and meaning. Improve the writing, not the opinions. Never add facts, quotes or claims that are not in the input. Keep placeholders such as `[link]` as they are.

### Steps

1. Read the whole input once before changing anything. Note its purpose, audience and voice.
2. Draw boxes: list the words and phrases that are wrong, vague, or an opportunity (principles 2–5).
3. Replace each box, working from definitions (principle 3). If nothing better occurs, leave the original. Not every box needs to change.
4. Fix indirection, ambiguity and ugly forms (principles 4, 5, 7).
5. Read the result for rhythm and structure, and adjust sentence length and paragraph order (principles 6, 8).
6. Check the result against principle 9. Undo any change that alters meaning or voice.
7. Copy the revised text to the clipboard, using a quoted heredoc delimiter so nothing in the text is expanded:

   ```bash
   pbcopy <<'MCPHEE_EOF'
   <revised text>
   MCPHEE_EOF
   ```

   If `pbcopy` is unavailable, try `wl-copy`, then `xclip -selection clipboard`. If none work, say the copy failed.

8. Report back in this shape:

   ```
   ## Revised
   <the full revised text>

   ## Changes
   | Before | After | Why |
   |--------|-------|-----|
   | <original words> | <new words> | <principle name>: <one-line reason> |

   ## Left alone
   <boxed words you considered and kept, and why — omit if none>

   Copied to clipboard.
   ```

   Keep each "Why" to one line and name the principle. Group repeated changes of the same kind into one row.

### Example

**Incorrect:**

> **Changes**
> - Improved flow and clarity throughout.
> - Made the language more engaging.

The reasons are generic, name no principle, and don't show what changed. "More engaging" usually means fancier words, which is the thesaurus trap.

**Correct:**

> | Before | After | Why |
> |--------|-------|-----|
> | "a really awesome affordance" | "lets you annotate it inline" | Dictionary, not thesaurus: say what it does instead of praising it |
> | "Lucas, someone" | "Lucas Meijer" | No indirection: introduce the person fully the first time |
> | "it doesn't really work anymore, like, you just need to work through it" | "That doesn't work anymore." | Write for the ear: a short sentence carries the turn |
