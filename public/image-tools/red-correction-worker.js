let source = null;
const srgbToLinear = new Float32Array(256);
for (let i = 0; i < 256; i += 1) {
  const value = i / 255;
  srgbToLinear[i] = value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
}
function labF(value) {
  return value > 0.008856451679 ? Math.cbrt(value) : (7.787037037 * value) + (16 / 116);
}
function labInvF(value) {
  const cube = value * value * value;
  return cube > 0.008856451679 ? cube : (value - 16 / 116) / 7.787037037;
}
function linearToByte(value) {
  const clamped = Math.max(0, Math.min(1, value));
  const encoded = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(encoded * 255)));
}
function smoothstep(edge0, edge1, value) {
  const normalized = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return normalized * normalized * (3 - 2 * normalized);
}
function directionalWeight(axisValue, offset) {
  if (offset < 0) return smoothstep(0.5, 8, axisValue);
  if (offset > 0) return smoothstep(0.5, 8, -axisValue);
  return 0;
}
function luminanceWeight(lightness) {
  const shadowWeight = smoothstep(2, 10, lightness);
  const highlightWeight = 1 - smoothstep(90, 99, lightness);
  return shadowWeight * highlightWeight;
}
function correct(input, manualA, manualB) {
  const output = new Uint8ClampedArray(input.length);
  if (Math.abs(manualA) < 1e-9 && Math.abs(manualB) < 1e-9) {
    output.set(input);
    return output;
  }
  for (let i = 0; i < input.length; i += 4) {
    const red = srgbToLinear[input[i]];
    const green = srgbToLinear[input[i + 1]];
    const blue = srgbToLinear[input[i + 2]];
    const x = (0.4124564 * red + 0.3575761 * green + 0.1804375 * blue) / 0.95047;
    const y = 0.2126729 * red + 0.7151522 * green + 0.072175 * blue;
    const z = (0.0193339 * red + 0.119192 * green + 0.9503041 * blue) / 1.08883;
    const fx = labF(x);
    const fy = labF(y);
    const fz = labF(z);
    const lightness = (116 * fy) - 16;
    const originalA = 500 * (fx - fy);
    const originalB = 200 * (fy - fz);
    const protectWeight = luminanceWeight(lightness);
    const aWeight = protectWeight * directionalWeight(originalA, manualA);
    const bWeight = protectWeight * directionalWeight(originalB, manualB);
    if (aWeight < 0.0001 && bWeight < 0.0001) {
      output[i] = input[i];
      output[i + 1] = input[i + 1];
      output[i + 2] = input[i + 2];
      output[i + 3] = input[i + 3];
      continue;
    }
    const correctedA = originalA + (manualA * aWeight);
    const correctedB = originalB + (manualB * bWeight);
    const correctedFx = fy + correctedA / 500;
    const correctedFz = fy - correctedB / 200;
    const correctedX = 0.95047 * labInvF(correctedFx);
    const correctedY = labInvF(fy);
    const correctedZ = 1.08883 * labInvF(correctedFz);
    const linearRed = 3.2404542 * correctedX - 1.5371385 * correctedY - 0.4985314 * correctedZ;
    const linearGreen = -0.969266 * correctedX + 1.8760108 * correctedY + 0.041556 * correctedZ;
    const linearBlue = 0.0556434 * correctedX - 0.2040259 * correctedY + 1.0572252 * correctedZ;
    output[i] = linearToByte(linearRed);
    output[i + 1] = linearToByte(linearGreen);
    output[i + 2] = linearToByte(linearBlue);
    output[i + 3] = input[i + 3];
  }
  return output;
}
onmessage = event => {
  const message = event.data;
  if (message.type === "init") {
    source = new Uint8ClampedArray(message.buffer);
    postMessage({ type:"ready" });
    return;
  }
  if (message.type === "process") {
    if (!source) {
      postMessage({ type:"error", message:"图片尚未读取完成" });
      return;
    }
    const startedAt = performance.now();
    const output = correct(source, message.manualA, message.manualB);
    postMessage({
      type:"result",
      width:message.width,
      height:message.height,
      duration:performance.now() - startedAt,
      buffer:output.buffer,
    }, [output.buffer]);
  }
};