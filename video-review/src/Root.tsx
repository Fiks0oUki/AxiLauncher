import React from 'react';
import { Composition } from 'remotion';
import { MainVideo } from './MainVideo';

const FPS = 30;
const SCENE_FRAMES = 3 * FPS;
const SCENE_COUNT = 5;

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="MainVideo"
      component={MainVideo}
      durationInFrames={SCENE_FRAMES * SCENE_COUNT}
      fps={FPS}
      width={1080}
      height={1920}
    />
  );
};
