import { useState } from "react";
import { planLink, siteLookup } from "../core/link";
import { Dialog } from "./Dialog";
import type { Save } from "./config";

/**
 * The current configuration (the page), named saves of it, and a reset of everything.
 * A save changes only on request: Save adds a new one, "Overwrite" replaces one, and Load copies one into the current configuration.
 * The reset asks for a second click.
 */
export function Saves<R>({
  saves,
  same,
  onSave,
  onLoad,
  onCopy,
  onOverwrite,
  onRename,
  onDelete,
  onReset,
  onClose,
  asText,
  onPaste,
  linked,
}: {
  saves: Save<R>[];
  same: (s: Save<R>) => boolean;
  onSave: (name: string) => void;
  onLoad: (s: Save<R>) => void;
  onCopy: (s: Save<R>) => void;
  onOverwrite: (s: Save<R>) => void;
  onRename: (s: Save<R>, name: string) => void;
  onDelete: (s: Save<R>) => void;
  onReset: () => void;
  onClose: () => void;
  /** The current games and shelves as text. */
  asText: () => string;
  /** A plan that a link brought, to show in the paste box. '': the link was damaged. */
  linked?: string;
  /** Uses a pasted plan. Returns a message, or throws an Error with one. */
  onPaste: (text: string) => string;
}) {
  const [pasted, setPasted] = useState(linked ?? "");
  const [said, setSaid] = useState(
    linked
      ? 'A link brought this plan. Click "Use this plan" to use it.'
      : linked === ""
        ? "The plan in the link is damaged. Ask for the link again."
        : "",
  );
  const paste = () => {
    try {
      setSaid(onPaste(pasted));
      setPasted("");
    } catch (e) {
      setSaid((e as Error).message);
    }
  };
  const copyText = async () => {
    await navigator.clipboard.writeText(asText());
    setSaid("The entire config is copied as text: games and shelves.");
  };
  const copyLink = async () => {
    await navigator.clipboard.writeText(
      await planLink(asText(), siteLookup, location.origin),
    );
    setSaid(
      "A link to the entire config is copied. Whoever opens it can use it.",
    );
  };
  const [name, setName] = useState("");
  // The first "Save N" that no save uses yet.
  let n = saves.length + 1;
  while (saves.some((s) => s.name === `Save ${n}`)) n++;
  // The save whose name is being edited. Enter or a click elsewhere keeps the new name, Escape drops it.
  const [renaming, setRenaming] = useState<number | null>(null);
  // The button that waits for its second click.
  const [armed, setArmed] = useState<string | null>(null);
  const twice = (id: string, act: () => void) => () => {
    if (armed === id) {
      setArmed(null);
      act();
    } else setArmed(id);
  };
  return (
    <Dialog title="Saves" className="narrow saves" onClose={onClose}>
      <p className="hint">
        The current configuration is what you see: your games, shelves, settings
        and plan. It keeps every change. A save is a copy of it that changes
        only when you click "Overwrite". Load copies a save back into the
        current configuration. Saves stay in this browser.
      </p>
      <form
        className="save-list current"
        onSubmit={(e) => {
          e.preventDefault();
          onSave(name.trim() || `Save ${n}`);
          setName("");
        }}
      >
        <span className="name">Current configuration</span>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={`Save ${n}`}
          aria-label="Name of the save"
        />
        <button className="primary">Save</button>
      </form>
      {saves.length > 0 ? (
        <ul className="save-list">
          {saves.map((s) => (
            <li key={s.at}>
              {renaming === s.at ? (
                <input
                  className="rename"
                  autoFocus
                  defaultValue={s.name}
                  aria-label="New name of the save"
                  onFocus={(e) => e.target.select()}
                  onBlur={(e) => {
                    if (e.target.value.trim())
                      onRename(s, e.target.value.trim());
                    setRenaming(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                    if (e.key === "Escape") {
                      e.preventDefault();
                      e.stopPropagation();
                      e.currentTarget.value = "";
                      e.currentTarget.blur();
                    }
                  }}
                />
              ) : (
                <span
                  className="name"
                  title="Click to rename"
                  onClick={() => setRenaming(s.at)}
                >
                  {s.name}
                  {same(s) && <span className="when"> · same as current</span>}
                </span>
              )}
              <span className="when">
                {new Date(s.at).toLocaleString(undefined, {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
              </span>
              <button onClick={() => onLoad(s)} disabled={same(s)}>
                Load
              </button>
              <button
                onClick={() => onOverwrite(s)}
                disabled={same(s)}
                title="Replace this save with the current configuration"
              >
                Overwrite
              </button>
              <button onClick={() => onCopy(s)}>Copy</button>
              <button onClick={() => onDelete(s)}>Delete</button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="hint">No saves yet.</p>
      )}
      <h4 className="group">Plan as text</h4>
      <p className="hint">
        Give an AI chat app, such as ChatGPT or Claude, a photo or a list of
        your games, and the link{" "}
        <a href="/llms.txt" target="_blank">
          snug.jerbob.me/llms.txt
        </a>
        . Ask it for a Snug plan, and paste its answer here. Games with no size
        get the size of a game with the same name in Snug. An unsaved current
        configuration is kept as a save.
      </p>
      <textarea
        className="paste"
        value={pasted}
        onChange={(e) => setPasted(e.target.value)}
        rows={5}
        placeholder='{ "snug": 1, "games": [ ... ] }'
        aria-label="A plan as text"
      />
      <div className="row">
        <button className="primary" onClick={paste} disabled={!pasted.trim()}>
          Use this plan
        </button>
        <button onClick={copyText}>Copy the entire config as text</button>
        <button onClick={copyLink}>Copy a link to it</button>
      </div>
      {said && (
        <p className="hint" role="status">
          {said}
        </p>
      )}
      <h4 className="group">Start again</h4>
      <button onClick={twice("reset", onReset)}>
        {armed === "reset"
          ? "Click again to clear your game edits, shelves and settings. An unsaved current configuration is kept as a save."
          : "Reset everything to the defaults"}
      </button>
    </Dialog>
  );
}
