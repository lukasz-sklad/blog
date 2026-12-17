import React, { useEffect, useRef, useState } from 'react';

// Wizualizacja muzyki z Webampa w terminalu: słupki widma + wskaźniki wysterowania L/P.
// Dane bierze z analizatora Webampa (webamp.media.getAnalyser()), więc reaguje na to, co naprawdę gra.

const BARS = 28;
const VU_SEGMENTS = 18;
const VU_WIDTH = 150; // px na wskaźniki L/P po prawej
const HEIGHT = 56;
const MIN_HZ = 40;
const MAX_HZ = 16000;
const VU_FLOOR_DB = -48;

const STATUS_LABEL = { PLAYING: '▶', PAUSED: '❚❚', STOPPED: '■' };

// Kolor wg poziomu 0..1: zielony -> żółty -> czerwony (jak w Winampie)
const levelColor = (v) => (v > 0.85 ? '#ef4444' : v > 0.6 ? '#eab308' : '#22c55e');

const rmsLevel = (analyser, buf) => {
  analyser.getFloatTimeDomainData(buf);
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
  const rms = Math.sqrt(sum / buf.length);
  const db = rms > 0 ? 20 * Math.log10(rms) : VU_FLOOR_DB;
  return Math.min(1, Math.max(0, (db - VU_FLOOR_DB) / -VU_FLOOR_DB));
};

const AmpVisualizer = ({ webamp, theme }) => {
  const canvasRef = useRef(null);
  const [status, setStatus] = useState('STOPPED');
  const [title, setTitle] = useState('');

  // Stan odtwarzania i tytuł utworu
  useEffect(() => {
    const updateStatus = () => {
      try {
        setStatus(webamp.getMediaStatus ? webamp.getMediaStatus() : 'STOPPED');
      } catch (e) {}
    };
    updateStatus();
    const unsubscribeStore = webamp.store ? webamp.store.subscribe(updateStatus) : null;
    const unsubscribeTrack = webamp.onTrackDidChange
      ? webamp.onTrackDidChange((track) => {
          // Przy pauzie/stopie przychodzi null - wtedy zostaje ostatni tytuł
          const meta = track && track.metaData;
          if (meta) setTitle([meta.artist, meta.title].filter(Boolean).join(' - '));
        })
      : null;
    return () => {
      if (unsubscribeStore) unsubscribeStore();
      if (unsubscribeTrack) unsubscribeTrack();
    };
  }, [webamp]);

  // Rysowanie
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const g = canvas.getContext('2d');

    let frame = 0;
    let lastTime = 0;
    let audio = null; // { analyser, splitter, left, right, freq, timeBuf }
    const bars = new Float32Array(BARS);
    const peaks = new Float32Array(BARS);
    const vu = [0, 0];
    const vuPeaks = [0, 0];

    const connect = () => {
      const analyser = webamp.media && webamp.media.getAnalyser && webamp.media.getAnalyser();
      if (!analyser) return null;
      const ctx = analyser.context;
      const splitter = ctx.createChannelSplitter(2);
      const left = ctx.createAnalyser();
      const right = ctx.createAnalyser();
      left.fftSize = 1024;
      right.fftSize = 1024;
      analyser.connect(splitter);
      splitter.connect(left, 0);
      splitter.connect(right, 1);
      return {
        analyser,
        splitter,
        left,
        right,
        freq: new Uint8Array(analyser.frequencyBinCount),
        timeBuf: new Float32Array(left.fftSize),
      };
    };

    const draw = (time) => {
      frame = requestAnimationFrame(draw);
      const dt = lastTime ? Math.min(0.1, (time - lastTime) / 1000) : 0;
      lastTime = time;

      if (!audio) {
        try {
          audio = connect();
        } catch (e) {
          audio = null;
        }
      }

      // Odczyt danych audio
      if (audio) {
        const { analyser, freq } = audio;
        analyser.getByteFrequencyData(freq);
        const hzPerBin = analyser.context.sampleRate / analyser.fftSize;
        for (let i = 0; i < BARS; i++) {
          const f0 = MIN_HZ * Math.pow(MAX_HZ / MIN_HZ, i / BARS);
          const f1 = MIN_HZ * Math.pow(MAX_HZ / MIN_HZ, (i + 1) / BARS);
          const b0 = Math.min(freq.length - 1, Math.floor(f0 / hzPerBin));
          const b1 = Math.min(freq.length - 1, Math.max(b0, Math.ceil(f1 / hzPerBin) - 1));
          let max = 0;
          for (let b = b0; b <= b1; b++) if (freq[b] > max) max = freq[b];
          const v = max / 255;
          bars[i] = v > bars[i] ? v : Math.max(v, bars[i] - dt * 1.6); // szybko w górę, wolniej w dół
        }
        const levels = [rmsLevel(audio.left, audio.timeBuf), rmsLevel(audio.right, audio.timeBuf)];
        for (let c = 0; c < 2; c++) {
          vu[c] = levels[c] > vu[c] ? levels[c] : Math.max(levels[c], vu[c] - dt * 1.2);
        }
      } else {
        for (let i = 0; i < BARS; i++) bars[i] = Math.max(0, bars[i] - dt * 1.6);
        vu[0] = Math.max(0, vu[0] - dt * 1.2);
        vu[1] = Math.max(0, vu[1] - dt * 1.2);
      }
      for (let i = 0; i < BARS; i++) peaks[i] = bars[i] >= peaks[i] ? bars[i] : Math.max(0, peaks[i] - dt * 0.5);
      for (let c = 0; c < 2; c++) vuPeaks[c] = vu[c] >= vuPeaks[c] ? vu[c] : Math.max(0, vuPeaks[c] - dt * 0.4);

      // Rozmiar płótna wg szerokości terminala (okno można rozciągać)
      const dpr = window.devicePixelRatio || 1;
      const width = canvas.clientWidth;
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(HEIGHT * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(HEIGHT * dpr);
      }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, width, HEIGHT);

      const dark = theme === 'dark';
      const dim = dark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.07)';
      const capColor = dark ? '#e5e7eb' : '#374151';
      const labelColor = dark ? '#9ca3af' : '#6b7280';

      // Słupki widma
      const specWidth = Math.max(60, width - VU_WIDTH - 12);
      const gap = 2;
      const barWidth = Math.max(2, (specWidth - gap * (BARS - 1)) / BARS);
      const cell = 3;
      const cells = Math.floor(HEIGHT / cell);
      for (let i = 0; i < BARS; i++) {
        const x = i * (barWidth + gap);
        const lit = Math.round(bars[i] * cells);
        for (let k = 0; k < cells; k++) {
          const y = HEIGHT - (k + 1) * cell;
          g.fillStyle = k < lit ? levelColor(k / cells) : dim;
          g.fillRect(x, y + 1, barWidth, cell - 1);
        }
        const py = HEIGHT - Math.max(1, Math.round(peaks[i] * cells)) * cell;
        g.fillStyle = capColor;
        g.fillRect(x, py, barWidth, 1.5);
      }

      // Wskaźniki wysterowania L/P
      const vuX = width - VU_WIDTH;
      const segGap = 2;
      const segWidth = (VU_WIDTH - 14 - segGap * (VU_SEGMENTS - 1)) / VU_SEGMENTS;
      const rowHeight = 14;
      g.font = 'bold 10px monospace';
      g.textBaseline = 'middle';
      ['L', 'P'].forEach((label, c) => {
        const y = HEIGHT / 2 - rowHeight - 3 + c * (rowHeight + 6);
        g.fillStyle = labelColor;
        g.fillText(label, vuX, y + rowHeight / 2);
        const lit = Math.round(vu[c] * VU_SEGMENTS);
        const peakSeg = Math.min(VU_SEGMENTS - 1, Math.round(vuPeaks[c] * VU_SEGMENTS) - 1);
        for (let s = 0; s < VU_SEGMENTS; s++) {
          const x = vuX + 14 + s * (segWidth + segGap);
          g.fillStyle = s < lit || s === peakSeg ? levelColor(s / VU_SEGMENTS) : dim;
          g.fillRect(x, y, segWidth, rowHeight);
        }
      });
    };

    frame = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(frame);
      if (audio) {
        try {
          audio.analyser.disconnect(audio.splitter);
          audio.splitter.disconnect();
        } catch (e) {}
      }
    };
  }, [webamp, theme]);

  return (
    <div className={`px-3 pt-2 pb-2 border-b ${theme === 'dark' ? 'border-gray-800' : 'border-gray-200'}`}>
      <div className="flex justify-between items-center gap-2 text-xs font-mono mb-1">
        <span className={`truncate ${theme === 'dark' ? 'text-green-500' : 'text-blue-600'}`}>
          {STATUS_LABEL[status] || '■'} {title || 'Webamp'}
        </span>
        <span className="opacity-50 shrink-0">amp</span>
      </div>
      <canvas ref={canvasRef} className="block w-full" style={{ height: HEIGHT }} />
    </div>
  );
};

export default AmpVisualizer;
