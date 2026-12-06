import { sampleCascades } from './sampling.mjs';

self.onmessage = ({ data }) => {
  try {
    const result = sampleCascades(data.graph, data.settings, (done, total) => {
      self.postMessage({ type: 'progress', done, total });
    });
    self.postMessage({ type: 'complete', result });
  } catch (error) {
    self.postMessage({ type: 'error', message: error.message });
  }
};
