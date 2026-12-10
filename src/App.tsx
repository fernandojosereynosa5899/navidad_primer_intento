import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { WelcomeScreen } from './components/WelcomeScreen';
import { TopNavBar } from './components/TopNavBar';
import { SceneViewport, SceneViewportHandle } from './components/SceneViewport';
import { CinematicDock } from './components/CinematicDock';
import { SCENES } from './scenes';
import { ambientSynth } from './audio/ambientSynth';
import { CameraMode, SceneId } from './types/scene';

function readInitialRecipient(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('para');
  return raw ? raw.trim().slice(0, 32) : '';
}

export const App: React.FC = () => {
  const initialParam = useMemo(() => readInitialRecipient(), []);
  const [started, setStarted] = useState(false);
  const [recipientName, setRecipientName] = useState(initialParam || 'Ti');
  const [activeSceneId, setActiveSceneId] = useState<SceneId>(SCENES[0].id);
  const [cameraMode, setCameraMode] = useState<CameraMode>('auto');
  const [resetSignal, setResetSignal] = useState(0);
  const [isMuted, setIsMuted] = useState(false);

  const viewportRef = useRef<SceneViewportHandle | null>(null);

  const activeDescriptor = useMemo(
    () => SCENES.find((s) => s.id === activeSceneId) ?? SCENES[0],
    [activeSceneId]
  );

  useEffect(() => {
    return () => {
      ambientSynth.destroy();
    };
  }, []);

  const handleStart = useCallback(
    (name: string) => {
      setRecipientName(name);
      setStarted(true);
      ambientSynth.unlock();
      ambientSynth.setMuted(isMuted);
      ambientSynth.setScene(activeSceneId);
    },
    [activeSceneId, isMuted]
  );

  const handleSelectScene = useCallback((id: SceneId) => {
    setActiveSceneId(id);
    ambientSynth.setScene(id);
  }, []);

  const handleResetScene = useCallback(() => {
    setResetSignal((n) => n + 1);
  }, []);

  const handleToggleCameraMode = useCallback(() => {
    setCameraMode((prev) => (prev === 'auto' ? 'free' : 'auto'));
  }, []);

  const handleTriggerWish = useCallback(() => {
    viewportRef.current?.triggerWish();
    ambientSynth.playWishChime();
  }, []);

  const handleSavePostcard = useCallback(() => {
    const dedication = activeDescriptor.dedicationTemplate(recipientName);
    viewportRef.current?.capturePostcard(
      activeDescriptor.tabLabel,
      dedication,
      recipientName
    );
  }, [activeDescriptor, recipientName]);

  const handleToggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      ambientSynth.setMuted(next);
      return next;
    });
  }, []);

  const handleEditRecipient = useCallback(() => {
    setStarted(false);
  }, []);

  if (!started) {
    return <WelcomeScreen initialName={initialParam} onStart={handleStart} />;
  }

  return (
    <div className="relative h-dvh w-screen overflow-hidden bg-[#03050a] text-slate-100">
      <TopNavBar
        scenes={SCENES}
        activeSceneId={activeSceneId}
        recipientName={recipientName}
        isMuted={isMuted}
        onSelectScene={handleSelectScene}
        onResetScene={handleResetScene}
        onToggleMute={handleToggleMute}
        onEditRecipient={handleEditRecipient}
      />

      <main className="h-full w-full">
        <SceneViewport
          ref={viewportRef}
          descriptor={activeDescriptor}
          recipientName={recipientName}
          cameraMode={cameraMode}
          resetSignal={resetSignal}
        />
      </main>

      <CinematicDock
        dedication={activeDescriptor.dedicationTemplate(recipientName)}
        subtitle={activeDescriptor.subtitle}
        accentColor={activeDescriptor.accentColor}
        cameraMode={cameraMode}
        isMuted={isMuted}
        onToggleCameraMode={handleToggleCameraMode}
        onTriggerWish={handleTriggerWish}
        onSavePostcard={handleSavePostcard}
      />
    </div>
  );
};

export default App;
