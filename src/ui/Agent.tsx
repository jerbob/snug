import { useState } from "react";
import { Dialog } from "./Dialog";

// "Connect your AI agent": how to add Snug's MCP connector (src/mcp.ts) to an AI app, in pictures.
// public/connector/index.html has the same steps as a web page.

const URL = "https://snug.jerbob.me/mcp";
const PROMPT = "Make a Snug link for these shelves.";

/** A small shelf with boxes: a photo in the chat, or the plan in Snug. `planned` lines the boxes up. */
function MiniShelf({ planned = false }: { planned?: boolean }) {
  const colors = [
    "#4f7a5a",
    "#7a4f6b",
    "#4f5f7a",
    "#8a6a3f",
    "#3f7a7a",
    "#6b4f4f",
  ];
  const boxes = planned
    ? [
        [2, 22, 26, 6, 0],
        [2, 16, 26, 6, 1],
        [2, 10, 22, 6, 2],
        [32, 4, 6, 24, 3],
        [39, 6, 6, 22, 4],
        [46, 14, 13, 14, 5],
      ]
    : [
        [3, 21, 24, 7, 0],
        [5, 15, 20, 6, 2],
        [2, 10, 24, 5, 1],
        [34, 8, 7, 20, 3],
        [44, 18, 14, 10, 5],
        [42, 12, 9, 6, 4],
      ];
  return (
    <svg viewBox="0 0 62 32" className="mini-shelf" aria-hidden="true">
      <rect x="0" y="0" width="62" height="32" rx="2" fill="#2a2f38" />
      <rect x="1" y="2" width="29" height="27" fill="#14171c" />
      <rect x="32" y="2" width="29" height="27" fill="#14171c" />
      {boxes.map(([x, y, w, h, c], i) => (
        <rect
          key={i}
          x={x}
          y={y}
          width={w}
          height={h}
          rx="0.6"
          fill={colors[c]}
        />
      ))}
    </svg>
  );
}

function Step({
  n,
  title,
  children,
  picture,
}: {
  n: number;
  title: string;
  children: React.ReactNode;
  picture: React.ReactNode;
}) {
  return (
    <li className="agent-step">
      <div className="agent-step-text">
        <span className="agent-n">{n}</span>
        <div>
          <h3>{title}</h3>
          {children}
        </div>
      </div>
      <div className="agent-picture">{picture}</div>
    </li>
  );
}

export function Agent({ onClose }: { onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(URL);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <Dialog
      title="Connect your AI agent"
      onClose={onClose}
      className="agent-dialog"
      footer={
        <a
          className="agent-more"
          href="/connector/"
          target="_blank"
          rel="noopener"
        >
          More detail
        </a>
      }
    >
      <p className="agent-intro">
        Add Snug to an AI app such as Claude once. Then send it a photo of your
        shelves, and it gives you a link to the same shelves in Snug. It is
        free, with no sign-in.
      </p>
      <ol className="agent-steps">
        <Step
          n={1}
          title="Copy Snug's MCP address"
          picture={
            <div className="mock">
              <div className="mock-field">
                <code>{URL}</code>
              </div>
              <button className="primary" onClick={copy}>
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
          }
        >
          <p>Your AI app connects to Snug at this address.</p>
        </Step>

        <Step
          n={2}
          title="Add it to your AI app"
          picture={
            <div className="mock mock-window">
              <div className="mock-path">
                <span>Customize</span>
                <i>›</i>
                <span>Connectors</span>
                <i>›</i>
                <span>+ Add</span>
                <i>›</i>
                <span>Add custom connector</span>
              </div>
              <div className="mock-form">
                <label>Name</label>
                <div className="mock-field">Snug</div>
                <label>URL</label>
                <div className="mock-field">
                  <code>{URL}</code>
                </div>
                <label>Sign-in</label>
                <div className="mock-field">None</div>
                <div className="mock-button">Add</div>
              </div>
            </div>
          }
        >
          <p>
            In Claude, open Customize, then Connectors. Click "+ Add", then "Add
            custom connector", and paste the address. Choose no sign-in.
          </p>
          <p className="agent-note">
            Other AI apps that take MCP connectors use the same address. On a
            phone, add it once on the website: the app then has it too.
          </p>
        </Step>

        <Step
          n={3}
          title="Send a photo of your shelves"
          picture={
            <div className="mock mock-chat">
              <div className="bubble me">
                <MiniShelf />
                <span>{PROMPT}</span>
              </div>
            </div>
          }
        >
          <p>
            Start a new chat, turn on Snug, and send a straight-on photo with
            this message. A list of your games works too.
          </p>
        </Step>

        <Step
          n={4}
          title="Open the link"
          picture={
            <div className="mock mock-chat">
              <div className="bubble ai">
                <span>Here are your shelves in Snug:</span>
                <span className="mock-link">snug.jerbob.me/#z=…</span>
              </div>
              <div className="mock-arrow">↓</div>
              <div className="mock-snug">
                <MiniShelf planned />
              </div>
            </div>
          }
        >
          <p>
            Snug opens with your shelves as they are. Click "Use this plan",
            save it, then let Snug find a better plan.
          </p>
        </Step>
      </ol>
    </Dialog>
  );
}
