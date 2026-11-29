// Every colour in the viewer, in one place: "Classic bright, white answer", chosen by the owner
// (2026-11-01) from a review of 14 palettes.
//
// Rules it follows:
//  * one meaning = one colour everywhere (pruned nodes and pruned links share orchid)
//  * the answer row is white, so the result reads as the result
//  * strength / probability / charge change brightness, never the colour
//  * gold (#EFBF04, the owner's) always means "growing new connections"

export const P = {
  background: "#0b0d12", box: "#2c3340", text: "#f2f4f7", outline: "rgba(11, 13, 18, 0.9)",

  exposed: "#3d8bff", // exposed layers: vivid blue
  hidden: "#ff4d4f", // hidden layers: vivid red
  inhibitoryShade: 0.45, // inhibitory neurons: their layer colour at this brightness
  outputDim: "#272b33", // answer row: dim for ~0% ...
  outputLit: "#ffffff", // ... white for ~100%

  weightPositive: "#ff9f1c", // connection weights: bright orange (+) ...
  weightNegative: "#a07cff", // ... bright violet (-)

  charge: "#ff8a00", // firing: charging toward threshold ...
  spike: "#fff36b", // ... and the spike

  growing: "#efbf04", // rewiring: gold = growing new connections
  pruned: "#e05cff", // orchid = connections being pruned
  neutral: "#363c48", // neither (in gold/orchid mode)
  newLink: "#ffffff", newLinkFaded: "#4d535e", prunedLink: "#e05cff",
  flash: "#ffffff", // collision flash

  groups: ["#ffd60a", "#2ee66b", "#e05cff", "#ff8a00", "#2ad4ff", "#ff5ca8"], // custom connection groups
  apart: "#ff4d4f", closer: "#3d8bff", // custom lines: moving apart / closer

  chartTrain: "#a07cff", chartHeldOut: "#2ad4ff", chartPlain: "#c3cad6", // dashboard lines: training image / held-out images / other

  imageInk: "#f2f4f7", imagePaper: "#141820", imageGrid: "#2c3340", // the input digit
};
