import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { loadCase } from '../../cases/contentRepo.ts';
import { getSession, listSessions, receive } from '../../cases/coopRepo.ts';
import type { CoopSession } from '../../cases/coopTypes.ts';
import { RoomLink } from '../../cases/room.ts';
import { sound } from '../../audio/sound.ts';
import { haptic } from '../../audio/haptics.ts';

/**
 * Vigía de las partidas en pareja con sala, montado en toda la app (salvo
 * dentro de la propia partida, donde escucha RoomBridge). Si el compañero firma
 * la acusación mientras estás en otra pantalla —o con el iPhone bloqueado—, el
 * expediente se cierra aquí también y se abre el informe final: les sale a los
 * dos. Si propone una acusación, se abre para firmarla.
 */
export function CoopWatcher() {
  const location = useLocation();
  const navigate = useNavigate();
  const [sessions, setSessions] = useState<CoopSession[]>([]);
  const go = useRef(navigate);
  go.current = navigate;

  // Se relee al cambiar de pantalla (pudo crearse o cerrarse una partida) y al volver a la app.
  useEffect(() => {
    const load = () => void listSessions().then(setSessions, () => undefined);
    load();
    document.addEventListener('visibilitychange', load);
    return () => document.removeEventListener('visibilitychange', load);
  }, [location.pathname]);

  const inside = /\/pareja\/([^/]+)/.exec(location.pathname)?.[1];
  const live = sessions.filter((x) => x.status === 'active' && x.room && x.myRole && x.key && x.id !== inside);
  const ids = live.map((x) => x.id).join(',');

  useEffect(() => {
    const links = live.map(
      (x) =>
        new RoomLink(x.room!, `${x.me?.n ?? 'yo'}-${x.myRole ?? 'X'}`, (code) => {
          void (async () => {
            const current = await getSession(x.id);
            if (!current || current.status !== 'active') return;
            const r = await receive(await loadCase(current.caseId), current, code);
            if (!r.ok) return;
            if (r.value.kind === 'answer' && r.value.session.status === 'closed') {
              sound.play('stamp');
              haptic('confirm');
              void go.current(`/pareja/${x.id}/informe`);
            } else if (r.value.kind === 'propose') {
              sound.play('phone');
              haptic('confirm');
              void go.current(`/pareja/${x.id}/acusacion`);
            } else setSessions(await listSessions());
          })();
        }),
    );
    return () => links.forEach((l) => l.close());
    // Solo cambia cuando cambia el conjunto de partidas vigiladas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);
  return null;
}
