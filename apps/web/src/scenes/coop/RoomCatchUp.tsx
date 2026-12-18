import { useEffect, useRef } from 'react';
import { loadCase } from '../../cases/contentRepo.ts';
import { getSession, receive } from '../../cases/coopRepo.ts';
import type { CoopSession } from '../../cases/coopTypes.ts';
import { RoomLink } from '../../cases/room.ts';

/**
 * En «Mis partidas», las partidas en sala que siguen abiertas escuchan su sala:
 * si el compañero firmó la acusación mientras este iPhone estaba bloqueado, el
 * expediente se cierra aquí también sin tener que entrar en él.
 */
export function RoomCatchUp({ sessions, onChange }: { sessions: CoopSession[]; onChange: () => void }) {
  const changed = useRef(onChange);
  changed.current = onChange;
  const live = sessions.filter((x) => x.status === 'active' && x.room && x.myRole && x.key);
  const ids = live.map((x) => x.id).join(',');
  useEffect(() => {
    const links = live.map(
      (x) =>
        new RoomLink(x.room!, `${x.me?.n ?? 'yo'}-${x.myRole ?? 'X'}`, (code) => {
          void (async () => {
            const current = await getSession(x.id);
            if (!current || current.status !== 'active') return;
            const r = await receive(await loadCase(current.caseId), current, code);
            if (r.ok) changed.current();
          })();
        }),
    );
    return () => links.forEach((l) => l.close());
    // Solo cambia cuando cambia el conjunto de partidas abiertas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);
  return null;
}
