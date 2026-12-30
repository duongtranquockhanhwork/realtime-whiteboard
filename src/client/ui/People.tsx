import { useState } from "react";
import { loadProfile, PEER_COLORS, saveProfile, type Profile } from "../profile";
import type { Session } from "../session";
import type { Stage } from "../stage/stage";
import { useUi } from "../store";
import { usePeople } from "./hooks";
import { Popover } from "./Popover";

const initials = (name: string) => name.split(/\s+/).slice(0, 2).map((word) => [...word][0]?.toUpperCase() ?? "").join("");

/** Who is here. Clicking somebody shows the board as they see it. */
export function People({ session: { awareness, ui }, stage }: { session: Session; stage: Stage }) {
  const people = usePeople(awareness);
  const following = useUi(ui, (state) => state.following);
  const [profile, setProfile] = useState<Profile>(loadProfile);
  const toggle = (clientId: number) => stage.follow(clientId === following ? null : clientId);

  const change = (next: Profile) => {
    setProfile(next);
    const named = { ...next, name: next.name.trim() || "Guest" };
    saveProfile(named);
    awareness.setLocalStateField("profile", named);
  };

  return (
    <div className="people">
      {people.slice(0, 4).map(({ clientId, name, color }) => (
        <button
          key={clientId}
          type="button"
          className="avatar"
          style={{ background: color }}
          title={`Follow ${name}`}
          aria-label={`Follow ${name}`}
          aria-pressed={clientId === following}
          onClick={() => toggle(clientId)}
        >
          {initials(name)}
        </button>
      ))}
      {people.length > 4 && <span className="avatar more">+{people.length - 4}</span>}
      <Popover
        label="People"
        className="people-card"
        button={(props) => (
          <button
            type="button"
            className="avatar is-me"
            style={{ background: PEER_COLORS[profile.color] }}
            aria-label="You and the others"
            title="You and the others"
            {...props}
          >
            {initials(profile.name)}
            {people.length > 0 && <span className="avatar-count">{people.length + 1}</span>}
          </button>
        )}
      >
        {(close) => (
          <>
            <label>
              Your name
              <input value={profile.name} maxLength={24} onChange={(event) => change({ ...profile, name: event.target.value })} />
            </label>
            <div className="profile-colors" role="group" aria-label="Your colour">
              {PEER_COLORS.map((color, i) => (
                <button
                  key={color}
                  type="button"
                  aria-label={`Colour ${i + 1}`}
                  aria-pressed={profile.color === i}
                  style={{ background: color }}
                  onClick={() => change({ ...profile, color: i })}
                />
              ))}
            </div>
            {people.length === 0 && <p>Nobody else is here right now.</p>}
            {people.length > 0 && (
              <ul>
                {people.map(({ clientId, name, color, watching }) => (
                  <li key={clientId}>
                    <span className="avatar" style={{ background: color }}>
                      {initials(name)}
                    </span>
                    <span className="people-name">
                      {name}
                      {watching && <small>watching</small>}
                    </span>
                    <button
                      type="button"
                      className="plain-button is-small"
                      onClick={() => {
                        toggle(clientId);
                        close();
                      }}
                    >
                      {clientId === following ? "Stop" : "Follow"}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </Popover>
    </div>
  );
}

/** Shows whose view this is, for as long as it is not this user's own. */
export function FollowFrame({ session: { awareness, ui }, stage }: { session: Session; stage: Stage }) {
  const following = useUi(ui, (state) => state.following);
  const person = usePeople(awareness).find(({ clientId }) => clientId === following);
  if (!person) return null;
  return (
    <div className="follow-frame" style={{ borderColor: person.color }}>
      <div className="follow-label" style={{ background: person.color }}>
        Following {person.name}
        <button type="button" onClick={() => stage.follow(null)}>
          Stop
        </button>
      </div>
    </div>
  );
}
