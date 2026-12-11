import React from 'react';
import {
  AbsoluteFill,
  Easing,
  Img,
  Sequence,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';

const SCENE_FRAMES = 90;

type Variant = 'fadeZoom' | 'slideLeft' | 'slideUp' | 'zoomOut' | 'flash';

interface SceneData {
  src: string;
  text: string;
  variant: Variant;
}

const SCENES: SceneData[] = [
  { src: 'images/1.png', text: 'AxiLauncher 🦎', variant: 'fadeZoom' },
  { src: 'images/2.png', text: 'Светлая и Тёмная темы', variant: 'slideLeft' },
  { src: 'images/3.png', text: 'Управление модами Modrinth', variant: 'slideUp' },
  { src: 'images/4.png', text: 'Удобный импорт сборок', variant: 'zoomOut' },
  { src: 'images/5.png', text: 'Скачай и играй!', variant: 'flash' },
];

const TEXT_START = 12;

const textStyle: React.CSSProperties = {
  fontSize: 76,
  fontWeight: 900,
  lineHeight: 1.15,
  letterSpacing: '-1.5px',
  color: '#ffffff',
  textAlign: 'center',
  WebkitTextStroke: '2px #000000',
  textShadow: '0 6px 26px rgba(0, 0, 0, 0.65), 0 2px 6px rgba(0, 0, 0, 0.5)',
};

const Scene: React.FC<{ data: SceneData }> = ({ data }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const duration = SCENE_FRAMES;

  let imageTransform = 'none';
  let imageOpacity = 1;

  if (data.variant === 'fadeZoom') {
    const scale = interpolate(frame, [0, duration], [1, 1.08], {
      extrapolateRight: 'clamp',
    });
    imageOpacity = interpolate(frame, [0, 18], [0, 1], {
      extrapolateRight: 'clamp',
    });
    imageTransform = `scale(${scale})`;
  } else if (data.variant === 'slideLeft') {
    const progress = spring({
      frame,
      fps,
      config: { damping: 200, stiffness: 90 },
      durationInFrames: 32,
    });
    const x = interpolate(progress, [0, 1], [-1080, 0]);
    imageTransform = `translateX(${x}px)`;
  } else if (data.variant === 'slideUp') {
    const progress = spring({
      frame,
      fps,
      config: { damping: 200, stiffness: 90 },
      durationInFrames: 32,
    });
    const y = interpolate(progress, [0, 1], [1920, 0]);
    imageTransform = `translateY(${y}px)`;
  } else if (data.variant === 'zoomOut') {
    const scale = interpolate(frame, [0, duration], [1.1, 1], {
      easing: Easing.out(Easing.cubic),
      extrapolateRight: 'clamp',
    });
    imageTransform = `scale(${scale})`;
  } else {
    const scale = interpolate(frame, [0, duration], [1, 1.06], {
      extrapolateRight: 'clamp',
    });
    imageOpacity = interpolate(frame, [duration - 24, duration], [1, 0], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    });
    imageTransform = `scale(${scale})`;
  }

  const textSpring = spring({
    frame: frame - TEXT_START,
    fps,
    config: { damping: 14, stiffness: 120, mass: 0.8 },
  });
  const textOpacity = interpolate(textSpring, [0, 1], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  let textTransform = 'none';
  if (data.variant === 'fadeZoom') {
    textTransform = `translateY(${(1 - textSpring) * 50}px)`;
  } else if (data.variant === 'slideLeft') {
    textTransform = `translateX(${(1 - textSpring) * -320}px)`;
  } else if (data.variant === 'slideUp') {
    textTransform = `translateY(${(1 - textSpring) * 130}px)`;
  } else if (data.variant === 'zoomOut') {
    textTransform = `scale(${0.85 + textSpring * 0.15})`;
  } else {
    textTransform = `scale(${0.85 + textSpring * 0.15})`;
  }

  return (
    <AbsoluteFill style={{ backgroundColor: '#000000' }}>
      <AbsoluteFill
        style={{
          transform: imageTransform,
          opacity: imageOpacity,
          overflow: 'hidden',
        }}
      >
        <Img
          src={staticFile(data.src)}
          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
        />
      </AbsoluteFill>

      <AbsoluteFill
        style={{
          background:
            'linear-gradient(to top, rgba(0,0,0,0.82) 0%, rgba(0,0,0,0.35) 32%, rgba(0,0,0,0) 58%)',
        }}
      />

      {data.variant === 'flash' && (
        <AbsoluteFill
          style={{
            backgroundColor: '#ffffff',
            opacity: interpolate(frame, [0, 10], [0.9, 0], {
              extrapolateRight: 'clamp',
            }),
          }}
        />
      )}

      <AbsoluteFill
        style={{
          justifyContent: 'flex-end',
          alignItems: 'center',
          padding: '0 70px 210px',
        }}
      >
        <div style={{ transform: textTransform, opacity: textOpacity }}>
          <span style={textStyle}>{data.text}</span>
        </div>
      </AbsoluteFill>

      {data.variant === 'flash' && (
        <AbsoluteFill
          style={{
            backgroundColor: '#000000',
            opacity: interpolate(frame, [duration - 26, duration], [0, 1], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
            }),
          }}
        />
      )}
    </AbsoluteFill>
  );
};

export const MainVideo: React.FC = () => {
  return (
    <AbsoluteFill style={{ backgroundColor: '#000000' }}>
      {SCENES.map((scene, index) => (
        <Sequence
          key={scene.src}
          from={index * SCENE_FRAMES}
          durationInFrames={SCENE_FRAMES}
          name={scene.text}
        >
          <Scene data={scene} />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
};
