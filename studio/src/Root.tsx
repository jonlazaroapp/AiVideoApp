import { Composition } from "remotion";
import { ManBehindTheScreen, FPS, totalFrames } from "./ManBehindTheScreen";
import { StoryReel, storyFrames, Scene, type SceneSpec } from "./StoryReel";

// One scene on its own, for checking how a planned scene looks (props: {spec}).
const ScenePreview: React.FC<{ spec: SceneSpec }> = ({ spec }) => <Scene spec={spec} d={150} idx={0} />;
const previewSpec = { name: "Preview", set: "ancestral_house", time: "night", lighting: "bulb", camera: "wide", characters: [], entity: { kind: "none", place: "corner", reveal: "fade_in" }, sfx: "none" } as SceneSpec;
import { PaintedReel } from "./PaintedReel";
import { Thumbnail, ThumbnailWide, thumbDefaults } from "./Thumbnail";

export const RemotionRoot: React.FC = () => (
  <>
    <Composition id="ManBehindTheScreen" component={ManBehindTheScreen} durationInFrames={totalFrames} fps={FPS} width={1080} height={1920} />
    <Composition id="PaintedReel" component={PaintedReel} durationInFrames={storyFrames} fps={FPS} width={1080} height={1920} />
    <Composition id="StoryReel" component={StoryReel} durationInFrames={storyFrames} fps={FPS} width={1080} height={1920} />
    <Composition id="Thumbnail" component={Thumbnail} durationInFrames={1} fps={FPS} width={1080} height={1920} defaultProps={thumbDefaults} />
    <Composition id="ThumbnailWide" component={ThumbnailWide} durationInFrames={1} fps={FPS} width={1280} height={720} defaultProps={thumbDefaults} />
    <Composition id="ScenePreview" component={ScenePreview} durationInFrames={150} fps={FPS} width={1080} height={1920} defaultProps={{ spec: previewSpec }} />
  </>
);
