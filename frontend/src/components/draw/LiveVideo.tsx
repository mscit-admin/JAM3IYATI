'use client';
import { useEffect, useRef, useState } from 'react';
import { Video, VideoOff } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/States';

type Room = { disconnect: () => Promise<void> | void };

/**
 * Optional live audio/video panel (LiveKit SFU). Draw results NEVER depend on this stream.
 * NOTE: the LiveKit connection path is UNTESTED in this repository (no LiveKit server available);
 * without LIVEKIT_* config the backend answers 503 LIVE_VIDEO_NOT_CONFIGURED and we show a calm notice.
 */
export function LiveVideo({ associationId, sessionId, isAdmin }: { associationId: string; sessionId: string; isAdmin: boolean }) {
  const [state, setState] = useState<'idle' | 'connecting' | 'live' | 'unavailable' | 'error'>('idle');
  const [msg, setMsg] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const room = useRef<Room | null>(null);

  useEffect(() => () => { void room.current?.disconnect(); }, []);

  const start = async () => {
    setState('connecting'); setMsg(null);
    try {
      const t = await api<{ url: string; token: string; canPublish: boolean; broadcastBlocked?: string }>(`/associations/${associationId}/draws/${sessionId}/live-token`, { method: 'POST' });
      // Untested path: requires a reachable LiveKit server.
      const lk = await import('livekit-client');
      const r = new lk.Room({ adaptiveStream: true, dynacast: true });
      r.on(lk.RoomEvent.TrackSubscribed, (track) => {
        if (track.kind === lk.Track.Kind.Video || track.kind === lk.Track.Kind.Audio) {
          const el = track.attach();
          el.className = 'w-full rounded-2xl bg-black';
          box.current?.appendChild(el);
        }
      });
      r.on(lk.RoomEvent.TrackUnsubscribed, (track) => { track.detach().forEach((el) => el.remove()); });
      if (t.broadcastBlocked) setMsg(t.broadcastBlocked);
      await r.connect(t.url, t.token);
      room.current = r;
      if (t.canPublish && isAdmin) {
        await r.localParticipant.enableCameraAndMicrophone();
        const pub = r.localParticipant.getTrackPublications().find((p) => p.track?.kind === lk.Track.Kind.Video);
        const el = pub?.track?.attach();
        if (el) { el.className = 'w-full rounded-2xl bg-black'; (el as HTMLVideoElement).muted = true; box.current?.appendChild(el); }
      }
      setState('live');
    } catch (e) {
      if (e instanceof ApiError && e.code === 'LIVE_VIDEO_NOT_CONFIGURED') { setState('unavailable'); setMsg(e.message); return; }
      setState('error'); setMsg(e instanceof ApiError ? e.message : 'تعذر الاتصال بالبث المرئي. القرعة تعمل بشكل طبيعي بدونه');
    }
  };

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card dark:border-slate-800 dark:bg-slate-900" aria-labelledby="live-video-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="live-video-title" className="flex items-center gap-2 font-extrabold"><Video className="h-5 w-5 text-rose-600" aria-hidden />البث المباشر (فيديو)</h2>
        {state === 'idle' && <Button size="sm" variant="outline" onClick={start}>{isAdmin ? 'بدء البث بالكاميرا' : 'مشاهدة البث'}</Button>}
        {state === 'live' && <Button size="sm" variant="ghost" icon={<VideoOff className="h-4 w-4" />} onClick={async () => { await room.current?.disconnect(); room.current = null; if (box.current) box.current.innerHTML = ''; setState('idle'); }}>إيقاف</Button>}
      </div>
      {state === 'connecting' && <p className="mt-2 text-sm text-slate-500">جارٍ الاتصال بالبث…</p>}
      {state === 'unavailable' && <Alert tone="info" className="mt-3" title="البث المرئي غير مفعّل">{msg ?? 'البث المرئي غير مفعّل على هذا الخادم.'} النتائج تُعرض أعلاه مباشرة من الخادم.</Alert>}
      {state === 'error' && <Alert tone="warning" className="mt-3">{msg}</Alert>}
      <div ref={box} className="mt-3 space-y-2" />
      <p className="mt-2 text-xs text-slate-500">الفيديو للمشاهدة فقط؛ نتائج القرعة مصدرها الخادم وحده.</p>
    </section>
  );
}
