# Listen together

Use the [Web app](https://muzinga.netlify.app), or open Dotify in a supported
Product Host. A room invitation is enough to join as a guest: no wallet,
signature or access payment is required just to hear the host's stream.

## Open a room

1. Choose music in **Music** and select **Open a room**. You can also start from
   **Rooms** and choose a track there.
2. Enter **Your name or nickname**. Optionally give the room a name and a short
   invitation so people can recognize its purpose when the music changes.
3. Choose who can find it. **Link only** is the default.
4. Select **Open the room**, then use **Invite** to share its link or QR code.

The host needs listening access to the selected track. Free music does not
require a wallet; protected music may require sign-in, a purchase or a supported
personhood proof. If access is missing, choose another playable track or follow
the listening-access action. Guests do not inherit that wallet requirement.

## Find or join a room

Open an invitation, or visit **Rooms**:

- The room galaxy searches automatically. Worldwide rooms can appear while
  a local position is still being obtained.
- Allow location when asked to find nearby rooms. Use the range control to
  choose an approximate search distance up to 42 km.
- Inspect a room to see its host, current music, connected count and visibility.
  Select **Join**, enter your nickname, then confirm entry.
- If someone sent a code instead, enter it in **Room code or link**.

Use the list alternative if you prefer it to the radar. Connected counts are
sessions, including the host, not verified unique people or proof that every
device can hear audio. An artist-presence badge appears only after the artist
has chosen to announce a verified visit.

## Choose visibility

| Choice    | Who can discover the room?                                                                                |
| --------- | --------------------------------------------------------------------------------------------------------- |
| Link only | People with an invitation; the room is not listed in discovery.                                           |
| Nearby    | People whose chosen approximate search area overlaps the host's allowed area. Both distance limits apply. |
| Everyone  | Worldwide discovery, without requiring the listener to share location.                                    |

Change visibility from **Who can find this room?** in the room's People area.
Changes in that sheet apply when you select **Done**; dismissing it leaves the
saved choice unchanged. Nearby availability depends on working device/Host
location support and permission. Sharing a network does not establish that two
devices have a usable location fix.

Exact coordinates are not published in discovery. Distance labels describe
approximate bands; the radar is not a geographic map. Link-only rooms can
contribute to private artist activity totals without exposing their identity.

## Follow a song in Lagon

In the **Le fil** client candidate, you can stay quiet or join the conversation.
Music shows Worldwide invitations without asking for location. Open **Rooms**
to look nearby. With no live invitation, **Join by link** is beside **Open a room**.

1. In Chat, open a message’s actions and choose **Reply**. Start typing.
2. Tap the artist credit above the conversation. Choose **Save** beside the
   release to keep it in favorites. The bookmark is private to this browser
   profile. **In session** means it will disappear when you reload.
3. **View listening options** shows the artist’s terms for listening on your own.
   A bookmark grants no listening rights. Choose **Stay in room** to keep
   listening together.
4. Choose **Back to listening**. Find **New messages**, finish the draft
   and send once. When you browse Music, **Resume room view** also takes
   you back. **React in room** shares a reaction with the people there.

Your unsent text stays in memory in the same Room under the same identity.
Leaving, switching identities or reloading clears it. If delivery is uncertain,
look for your message in Chat before trying again.

## While listening

Chat, react, or request a track for the host to consider. Guests can mute or
pause their own audio; the host controls the shared track. Browsing Music or
Rooms keeps the session available through the compact player. The same player
stays available in the artist studio.

**Leave** returns to the home screen and stops your room audio. **Close room**
ends a hosted room; when others are listening, the host confirms first. If the
host closes the room, guests return home with a short explanation.

Use the mini-player's **Close mini-player** button to stop listening and hide
it. In a room, a confirmation explains whether you are leaving as a guest or
closing the room as its host. Cancel keeps the room and audio intact. Choosing
music again reopens playback. Browsing or opening the artist studio by itself
does not close the room. To prepare a new artist release, leave the live room
first; the release draft is preserved and uploaded drafts do not autoplay.

**Hide** affects your own discovery view during this visit. Restore it through
**Hidden rooms** then **Show again**, if it is still available. **Report** also
hides the room and records an aggregate safety counter; it does not create a
durable moderation case, close the room or change access.
See the [discovery privacy contract](../design/dotify-nearby-discovery-privacy.md).

Tips are voluntary and separate from listening access. Connect when prompted;
the draft should resume with that identity. Approve only the intended payment.
Confirmation can take time: a pending result is not a reason to send it again.
Keep the contribution reference and use its status-check action instead.
See [Check a pending payment](recover-a-payment.md) for recovery steps.

## Continue a solo listen

On returning to Dotify, **Resume** on Music offers the last saved solo track,
position and upcoming queue for this account and network. Nothing plays until
you choose it. Access is checked again; a saved position never unlocks a track.
Saved listening stays on this device for up to seven days, without keys or audio.
Use **Dismiss saved listening** to remove it. Closing the mini-player also clears
it. Room links and room membership are never restored by this offer.

Where the browser or Product Host supports system media controls, the lock
screen or headset can play/pause. Hosts and solo listeners can also skip or seek;
guests retain local pause/resume. Device background behavior must be tested on
the actual Host version. See [how continuous listening works](../explanation/continuous-listening.md).

## If something interrupts

- **No nearby results:** wait for the location status, check device permission
  and try a wider range. A host may be Link only, outside either permitted area,
  or reconnecting. A direct invitation remains an alternative.
- **No audio:** use the displayed play/retry action and check local mute. A
  connected room or a moving progress bar alone does not prove audible media.
- **Reconnecting:** allow the session to recover. Closing a room explicitly
  removes it; changing apps does not intentionally close a healthy host session.
- **Unsupported Host:** follow the offered browser continuation when present.
  Native location and audio depend on the installed Host, OS and permissions.

For technical details, see [room mechanics](../explanation/listening-rooms.md).
For testing a release, use the [pilot plan](../operations/pilot-release-plan.md).
