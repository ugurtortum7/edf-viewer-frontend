import React, { useEffect, useState, useRef, useMemo } from 'react';
import { Line } from 'react-chartjs-2';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend
} from 'chart.js';
import { applyNotchFilter, applyBandpassFilter } from '../utils/SignalProcessing';
import { applyMontage } from '../utils/Montages';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Title, Tooltip, Legend);

// --- ASYNC PARSER (Değişmedi) ---
class AsyncEdfParser {
  constructor(url) {
    this.url = url;
    this.header = null;
    this.signals = [];
    this.decoder = new TextDecoder('ascii');
  }

  async fetchRange(start, end) {
    const response = await fetch(this.url, {
      headers: { 'Range': `bytes=${start}-${end - 1}` }
    });
    if (!response.ok) throw new Error(`Range Request Failed: ${response.statusText}`);
    return await response.arrayBuffer();
  }

  async init() {
    const mainHeaderBuffer = await this.fetchRange(0, 256);
    const mainView = new Uint8Array(mainHeaderBuffer);
    const readMainStr = (s, l) => this.decoder.decode(mainView.slice(s, s + l)).trim();

    const numRecords = parseInt(readMainStr(236, 8));
    const recordDuration = parseFloat(readMainStr(244, 8));
    const numSignals = parseInt(readMainStr(252, 4));
    
    const headerBytes = 256 + (numSignals * 256);
    const fullHeaderBuffer = await this.fetchRange(0, headerBytes);
    const fullView = new Uint8Array(fullHeaderBuffer);
    const readStr = (s, l) => this.decoder.decode(fullView.slice(s, s + l)).trim();

    this.header = { numRecords, recordDuration, numSignals, headerBytes };

    const ns = numSignals;
    const labelOff = 256;
    const physDimOff = labelOff + (ns * 16) + (ns * 80);
    const physMinOff = physDimOff + (ns * 8);
    const physMaxOff = physMinOff + (ns * 8);
    const digMinOff = physMaxOff + (ns * 8);
    const digMaxOff = digMinOff + (ns * 8);
    const samplesOff = digMaxOff + (ns * 8) + (ns * 80);

    for(let i=0; i<ns; i++) {
        const label = readStr(labelOff + (i*16), 16);
        const physDim = readStr(physDimOff + (i*8), 8);
        const pMin = parseFloat(readStr(physMinOff + (i*8), 8));
        const pMax = parseFloat(readStr(physMaxOff + (i*8), 8));
        const dMin = parseFloat(readStr(digMinOff + (i*8), 8));
        const dMax = parseFloat(readStr(digMaxOff + (i*8), 8));
        const sampleCount = parseInt(readStr(samplesOff + (i*8), 8));
        const safeSampleCount = isNaN(sampleCount) ? 256 : sampleCount;

        const gain = (pMax - pMin) / (dMax - dMin);
        const offset = pMin - (dMin * gain);

        this.signals.push({
            index: i,
            label: label || `Ch ${i+1}`,
            unit: physDim,
            samplesPerRecord: safeSampleCount,
            rate: safeSampleCount / recordDuration,
            bytesPerRecord: safeSampleCount * 2,
            gain: gain, 
            offset: offset
        });
    }
  }

  async getDataSlice(startTime, duration) {
    if (!this.header) return [];

    const startRecordIndex = Math.floor(startTime / this.header.recordDuration);
    const endRecordIndex = Math.min(
        this.header.numRecords, 
        Math.ceil((startTime + duration) / this.header.recordDuration)
    );

    if (startRecordIndex >= this.header.numRecords) return [];

    let bytesPerRecordAllSignals = 0;
    this.signals.forEach(s => bytesPerRecordAllSignals += s.bytesPerRecord);

    const startByte = this.header.headerBytes + (startRecordIndex * bytesPerRecordAllSignals);
    const recordsToRead = endRecordIndex - startRecordIndex;
    const totalBytesToRead = recordsToRead * bytesPerRecordAllSignals;

    const chunkBuffer = await this.fetchRange(startByte, startByte + totalBytesToRead);
    const view = new DataView(chunkBuffer);

    const resultData = this.signals.map(() => []);
    let currentOffset = 0;

    for (let r = 0; r < recordsToRead; r++) {
        for (let s = 0; s < this.header.numSignals; s++) {
            const signal = this.signals[s];
            for (let k = 0; k < signal.samplesPerRecord; k++) {
                if (currentOffset + 2 > chunkBuffer.byteLength) break;
                const rawVal = view.getInt16(currentOffset, true);
                const physVal = (rawVal * signal.gain) + signal.offset;
                resultData[s].push(physVal);
                currentOffset += 2;
            }
        }
    }
    return resultData;
  }
}

// --- VIEWER ---
const EdfViewer = ({ fileId, onBack }) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const parserRef = useRef(null);
  
  // State
  const [rawSignalsHeader, setRawSignalsHeader] = useState([]);
  const [rawVisibleData, setRawVisibleData] = useState([]); // Ham Veri
  
  const [windowStart, setWindowStart] = useState(0); 
  const WINDOW_SIZE = 10; 
  const [isFetchingData, setIsFetchingData] = useState(false);
  
  // Ayarlar
  const [filter50Hz, setFilter50Hz] = useState(true);
  const [amplitudeScale, setAmplitudeScale] = useState(1); 
  const [montageMode, setMontageMode] = useState('raw');

  // --- MONTAJ HESAPLAMA (GÜVENLİ HALE GETİRİLDİ) ---
  const { processedSignals, processedData } = useMemo(() => {
    // Veri yoksa veya boşsa, boş obje dön (HATA BURADAYDI)
    if (!rawSignalsHeader.length || !rawVisibleData.length) {
        return { processedSignals: [], processedData: [] };
    }
    
    const result = applyMontage(rawSignalsHeader, rawVisibleData, montageMode);
    return { 
        processedSignals: result.signals, 
        processedData: result.data 
    };
  }, [rawSignalsHeader, rawVisibleData, montageMode]);

  useEffect(() => {
    const initParser = async () => {
      try {
        setLoading(true);
        const url = `http://127.0.0.1:8000/api/files/${fileId}/download`;
        const parser = new AsyncEdfParser(url);
        await parser.init();
        
        parserRef.current = parser;
        setRawSignalsHeader(parser.signals);
        setLoading(false);
        loadDataSlice(parser, 0);
      } catch (err) {
        setError("Dosya açılamadı: " + err.message);
        setLoading(false);
      }
    };
    initParser();
  }, [fileId]);

  const loadDataSlice = async (parser, start) => {
      if (!parser) return;
      setIsFetchingData(true);
      try {
          const data = await parser.getDataSlice(start, WINDOW_SIZE);
          setRawVisibleData(data);
      } catch (err) {
          console.error(err);
      } finally {
          setIsFetchingData(false);
      }
  };

  const handleTimeChange = (newStart) => {
      const safeStart = Math.max(0, newStart);
      setWindowStart(safeStart);
      loadDataSlice(parserRef.current, safeStart);
  };

  const getChartData = (signalIndex) => {
    // İşlenmiş veri yoksa (henüz yükleniyorsa) null dön
    if (!processedData || !processedData[signalIndex]) return null;

    const signal = processedSignals[signalIndex];
    let data = processedData[signalIndex];
    
    if (!data || data.length === 0) return null;

    // 1. FİLTRELEME
    if (filter50Hz) {
        data = applyNotchFilter(data, signal.rate, 50);
        data = applyBandpassFilter(data);
    }

    // 2. AMPLITUDE SCALING
    const scaledData = data.map(v => v * amplitudeScale);

    const labels = data.map((_, i) => (windowStart + (i / (signal.rate || 256))).toFixed(2)); 

    return {
      labels,
      datasets: [{
          label: `${signal.label} (${signal.unit || 'uV'})`,
          data: scaledData,
          borderColor: '#2563eb', 
          borderWidth: 1.2,
          pointRadius: 0,
          tension: 0.1, 
          fill: false,
      }],
    };
  };

const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    layout: { padding: { left: 0, right: 10, top: 10, bottom: 0 } },
    plugins: { legend: { display: false }, tooltip: { enabled: false } },
    scales: {
        x: { 
            display: true, 
            // DİKEY ÇİZGİLER (ZAMAN): Her saniyede bir çizgi
            grid: { 
                display: true, 
                color: '#e5e7eb', // Hafif gri
                drawBorder: false,
            },
            ticks: { 
                maxTicksLimit: 11, // 0'dan 10'a kadar ~11 çizgi
                color: '#9ca3af',
                callback: function(val, index) {
                    // Sadece tam saniyeleri göster (0.0, 1.0, 2.0...)
                    // Bu kısım Chart.js'in veri yoğunluğuna göre otomatik ayarlanır
                    return this.getLabelForValue(val).endsWith('.0') 
                        ? this.getLabelForValue(val).split('.')[0] + 's' 
                        : '';
                }
            } 
        }, 
        y: { 
            display: true, 
            // YATAY ÇİZGİLER (VOLTAJ): Genliği ölçmek için
            grid: { 
                display: true, 
                color: '#f3f4f6', 
                borderDash: [5, 5] // Kesikli çizgi olsun, sinyalle karışmasın
            },
            ticks: { 
                font: { size: 9 }, 
                color: '#6b7280', 
                maxTicksLimit: 5 
            }
        }
    },
    elements: { point: { radius: 0 } }
  };

  if (error) return <div className="p-10 text-center text-red-500 font-medium">{error}</div>;

  return (
    <div className="flex flex-col h-full bg-[#f8f9fa]">
      
      {/* HEADER */}
      <div className="flex items-center justify-between px-8 py-4 bg-white border-b border-gray-200 shadow-sm z-20">
        <div className="flex items-center gap-5">
            <button onClick={onBack} className="p-2 -ml-2 rounded-full hover:bg-gray-100 transition-all">
                <svg className="w-5 h-5 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" /></svg>
            </button>
            <div>
                <h2 className="font-bold text-gray-900 text-lg">Sinyal Analizi</h2>
                <div className="flex items-center gap-2 text-xs text-gray-500">
                   {/* Eğer processedSignals henüz yoksa 0 göster */}
                   <span className="font-mono">{processedSignals ? processedSignals.length : 0} Kanal</span>
                   <span>•</span>
                   <span>10s Pencere</span>
                </div>
            </div>
        </div>
        
        {/* KONTROL PANELİ */}
        <div className="flex items-center gap-4">
            
            {/* MONTAJ SEÇİMİ */}
            <select 
                value={montageMode}
                onChange={(e) => setMontageMode(e.target.value)}
                className="bg-gray-50 border border-gray-200 text-gray-700 text-sm rounded-lg focus:ring-blue-500 focus:border-blue-500 block p-2 outline-none font-medium"
            >
                <option value="raw">Ham Veri (Raw)</option>
                <option value="bipolar">Bipolar Montaj (Double Banana)</option>
            </select>

            {/* HASSASİYET */}
            <div className="flex items-center gap-2 bg-white px-2 py-1 rounded-lg border border-gray-200 shadow-sm">
                <span className="text-xs font-bold text-gray-500 uppercase px-1">Genlik:</span>
                <button onClick={() => setAmplitudeScale(prev => Math.max(0.1, prev - 0.5))} className="w-6 h-6 flex items-center justify-center bg-gray-100 hover:bg-gray-200 rounded text-gray-700 font-bold">-</button>
                <span className="text-sm font-mono w-8 text-center">{amplitudeScale}x</span>
                <button onClick={() => setAmplitudeScale(prev => prev + 0.5)} className="w-6 h-6 flex items-center justify-center bg-gray-100 hover:bg-gray-200 rounded text-gray-700 font-bold">+</button>
            </div>

            {/* FİLTRE */}
            <div className="flex items-center gap-2 bg-white px-3 py-1.5 rounded-lg border border-gray-200 shadow-sm hover:border-blue-300 transition-colors">
                <input 
                    type="checkbox" 
                    id="filterSwitch"
                    checked={filter50Hz}
                    onChange={(e) => setFilter50Hz(e.target.checked)}
                    className="w-4 h-4 text-blue-600 bg-gray-100 border-gray-300 rounded focus:ring-blue-500 cursor-pointer"
                />
                <label htmlFor="filterSwitch" className="text-sm font-medium text-gray-700 cursor-pointer select-none">
                    Gürültü Filtresi
                </label>
            </div>

            {/* ZAMAN KONTROLÜ */}
            <div className="flex items-center gap-4 bg-white p-1 rounded-xl border border-gray-200 shadow-sm">
                {isFetchingData && <span className="text-xs text-blue-500 animate-pulse px-2">Yükleniyor...</span>}
                <span className="font-mono text-sm text-gray-700 px-4 font-semibold border-r border-gray-100">
                    {windowStart.toFixed(1)}s
                </span>
                <div className="flex gap-1">
                    <button 
                        disabled={windowStart <= 0 || isFetchingData}
                        onClick={() => handleTimeChange(windowStart - WINDOW_SIZE)}
                        className="px-3 py-1.5 bg-gray-50 hover:bg-gray-100 rounded-lg text-sm font-medium text-gray-700 disabled:opacity-50"
                    >
                        &lt;
                    </button>
                    <button 
                        disabled={isFetchingData}
                        onClick={() => handleTimeChange(windowStart + WINDOW_SIZE)}
                        className="px-3 py-1.5 bg-black hover:bg-gray-800 text-white rounded-lg text-sm font-medium disabled:opacity-70"
                    >
                        &gt;
                    </button>
                </div>
            </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-6 space-y-4 scrollbar-hide">
        {/* processedSignals boşsa hiçbir şey gösterme, hata verme */}
        {processedSignals && processedSignals.map((signal, index) => (
            <div key={index} className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden hover:border-blue-200 transition-colors">
                <div className="flex justify-between items-center px-4 py-2 border-b border-gray-50 bg-gray-50/50">
                    <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-gray-400 w-6">{index + 1}</span>
                        <h3 className="font-semibold text-gray-800 text-xs uppercase tracking-wide">
                            {signal.label} <span className="text-gray-400 font-normal lowercase ml-1">({signal.unit || 'uV'})</span>
                        </h3>
                    </div>
                    <div className="text-[10px] font-mono text-gray-400">
                        {signal.rate ? signal.rate.toFixed(0) : 256} Hz
                    </div>
                </div>
                
                <div className="h-[150px] w-full p-2 relative">
                    {processedData[index] && processedData[index].length > 0 ? (
                        <Line data={getChartData(index)} options={chartOptions} />
                    ) : (
                        <div className="absolute inset-0 flex items-center justify-center text-gray-300 text-xs">
                             Yükleniyor...
                        </div>
                    )}
                </div>
            </div>
        ))}
        <div className="h-10"></div>
      </div>
    </div>
  );
};

export default EdfViewer;