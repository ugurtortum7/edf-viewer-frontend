import React, { useEffect, useState, useRef } from 'react';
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

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Title, Tooltip, Legend);

// --- ROBUST PARSER (Aynı) ---
class RobustEdfParser {
  constructor(arrayBuffer) {
    this.buffer = arrayBuffer;
    this.view = new DataView(arrayBuffer);
    this.decoder = new TextDecoder('ascii');
    this.header = this.readHeader();
    this.signals = this.readSignalHeaders();
  }

  readString(start, length) {
    return this.decoder.decode(new Uint8Array(this.buffer, start, length)).trim();
  }

  readHeader() {
    const numRecords = parseInt(this.readString(236, 8));
    const recordDuration = parseFloat(this.readString(244, 8));
    const numSignals = parseInt(this.readString(252, 4));
    const headerBytes = 256 + (numSignals * 256);
    return { numRecords, recordDuration, numSignals, headerBytes };
  }

  readSignalHeaders() {
    const ns = this.header.numSignals;
    const signals = [];
    const labelStart = 256;
    const samplesStart = 256 + (ns * 216); 

    for(let i=0; i<ns; i++) {
        const label = this.readString(labelStart + (i*16), 16);
        const sampleCountStr = this.readString(samplesStart + (i*8), 8);
        const sampleCount = parseInt(sampleCountStr);
        const safeSampleCount = isNaN(sampleCount) ? 256 : sampleCount;
        const rate = safeSampleCount / this.header.recordDuration;

        signals.push({
            index: i,
            label: label || `Ch ${i+1}`,
            samplesPerRecord: safeSampleCount,
            rate: rate
        });
    }
    return signals;
  }

  getDataSlice(startTime, duration) {
    const startRecordIndex = Math.floor(startTime / this.header.recordDuration);
    const endRecordIndex = Math.min(
        this.header.numRecords, 
        Math.ceil((startTime + duration) / this.header.recordDuration)
    );
    
    const resultData = this.signals.map(() => []);
    if (startRecordIndex >= this.header.numRecords) return resultData;

    let bytesPerRecord = 0;
    this.signals.forEach(s => bytesPerRecord += s.samplesPerRecord * 2);

    let currentOffset = this.header.headerBytes + (startRecordIndex * bytesPerRecord);

    for (let r = startRecordIndex; r < endRecordIndex; r++) {
        for (let s = 0; s < this.header.numSignals; s++) {
            const signal = this.signals[s];
            for (let k = 0; k < signal.samplesPerRecord; k++) {
                if (currentOffset + 2 > this.buffer.byteLength) break;
                const rawValue = this.view.getInt16(currentOffset, true);
                resultData[s].push(rawValue);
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
  const [parser, setParser] = useState(null);
  const [signalsHeader, setSignalsHeader] = useState([]);
  
  const [windowStart, setWindowStart] = useState(0); 
  const WINDOW_SIZE = 3; 
  const [visibleData, setVisibleData] = useState([]); 

  useEffect(() => {
    const loadFile = async () => {
      try {
        setLoading(true);
        const response = await fetch(`http://127.0.0.1:8000/api/files/${fileId}/download`);
        if (!response.ok) throw new Error("Dosya indirilemedi");
        
        const blob = await response.blob();
        if (blob.size < 256) throw new Error("Dosya hatalı");

        const arrayBuffer = await blob.arrayBuffer();
        const newParser = new RobustEdfParser(arrayBuffer);
        
        setParser(newParser);
        setSignalsHeader(newParser.signals);
        setLoading(false);

      } catch (err) {
        setError(err.message);
        setLoading(false);
      }
    };
    loadFile();
  }, [fileId]);

  useEffect(() => {
    if (!parser) return;
    const rawDataSlice = parser.getDataSlice(windowStart, WINDOW_SIZE);
    setVisibleData(rawDataSlice);
  }, [parser, windowStart]);

  const getChartData = (signalIndex) => {
    if (!visibleData[signalIndex]) return null;
    const signal = signalsHeader[signalIndex];
    const data = visibleData[signalIndex];
    if (data.length === 0) return null;

    const labels = data.map((_, i) => i); 

    return {
      labels,
      datasets: [{
          label: signal.label,
          data: data,
          borderColor: '#2563eb', 
          borderWidth: 1.5,
          pointRadius: 0,
          tension: 0.3, 
          fill: false,
      }],
    };
  };

  const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    layout: {
        padding: { left: 0, right: 10, top: 10, bottom: 0 }
    },
    plugins: { 
        legend: { display: false }, 
        tooltip: { enabled: false } 
    },
    scales: {
        x: { display: false }, 
        y: { 
            display: true, 
            grid: { 
                display: true, 
                color: '#f3f4f6', 
                drawBorder: false 
            },
            ticks: { 
                font: { size: 10, family: "'Inter', sans-serif" },
                color: '#9ca3af',
                padding: 10, 
                maxTicksLimit: 5 
            },
            border: { display: false } 
        }
    },
    elements: { point: { radius: 0 } }
  };

  if (loading) return (
    <div className="h-full flex flex-col items-center justify-center space-y-4">
       <div className="w-10 h-10 border-4 border-gray-200 border-t-blue-600 rounded-full animate-spin"></div>
       <p className="text-gray-400 text-sm font-medium">Sinyaller analiz ediliyor...</p>
    </div>
  );

  if (error) return <div className="p-10 text-center text-red-500 font-medium">{error}</div>;

  return (
    <div className="flex flex-col h-full bg-[#f8f9fa]">
      
      {/* HEADER */}
      <div className="flex items-center justify-between px-8 py-5 bg-white border-b border-gray-200 shadow-[0_2px_15px_-3px_rgba(0,0,0,0.07)] z-20">
        <div className="flex items-center gap-5">
            <button onClick={onBack} className="group p-2 -ml-2 rounded-full hover:bg-gray-100 transition-all">
                <div className="w-8 h-8 flex items-center justify-center bg-gray-50 rounded-full border border-gray-200 group-hover:border-gray-300 group-hover:scale-105 transition-all">
                   <svg className="w-4 h-4 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" /></svg>
                </div>
            </button>
            <div>
                <h2 className="font-bold text-gray-900 text-xl tracking-tight">Sinyal Analizi</h2>
                <div className="flex items-center gap-2 text-xs text-gray-500 font-medium mt-0.5">
                    <span className="bg-blue-50 text-blue-700 px-2 py-0.5 rounded border border-blue-100">
                        {parser?.header.numSignals} Kanal
                    </span>
                    <span>•</span>
                    <span>{(parser?.header.numRecords * parser?.header.recordDuration).toFixed(0)}sn Toplam Kayıt</span>
                </div>
            </div>
        </div>
        
        {/* KONTROL PANELİ - ZAMAN ARALIĞI DÜZELTİLDİ */}
        <div className="flex items-center gap-4 bg-white p-1.5 rounded-xl border border-gray-200 shadow-sm">
             <span className="font-mono text-sm text-gray-700 px-3 font-semibold min-w-[120px] text-center border-r border-gray-100">
                {/* BURASI DÜZELTİLDİ: ARTIK ARALIK GÖSTERİYOR */}
                {windowStart.toFixed(1)}s - {(windowStart + WINDOW_SIZE).toFixed(1)}s
             </span>
             <div className="flex gap-2">
                <button 
                    disabled={windowStart <= 0}
                    onClick={() => setWindowStart(Math.max(0, windowStart - WINDOW_SIZE))}
                    className="flex items-center gap-2 px-4 py-2 bg-gray-100 text-gray-700 hover:bg-gray-200 rounded-lg transition-all disabled:opacity-50 text-sm font-medium"
                >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
                    Geri
                </button>
                <button 
                    onClick={() => setWindowStart(windowStart + WINDOW_SIZE)}
                    className="flex items-center gap-2 px-4 py-2 bg-black text-white hover:bg-gray-800 rounded-lg transition-all shadow-md active:scale-95 text-sm font-medium"
                >
                    İleri
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
                </button>
            </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-8 space-y-6 scrollbar-hide">
        {signalsHeader.map((signal, index) => (
            <div key={index} className="bg-white rounded-2xl shadow-[0_4px_20px_-4px_rgba(0,0,0,0.05)] border border-gray-100 overflow-hidden hover:border-blue-300 transition-colors duration-300">
                <div className="flex justify-between items-center px-6 py-3 border-b border-gray-50 bg-gray-50/30">
                    <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center text-xs font-bold border border-blue-100">
                            {index + 1}
                        </div>
                        <h3 className="font-semibold text-gray-800 text-sm tracking-wide">{signal.label}</h3>
                    </div>
                    <div className="text-[10px] font-mono font-medium text-gray-400">
                        {isNaN(signal.rate) ? '?' : signal.rate.toFixed(0)} Hz
                    </div>
                </div>
                
                <div className="h-[180px] w-full p-4 relative">
                    {visibleData[index] && visibleData[index].length > 0 ? (
                        <Line data={getChartData(index)} options={chartOptions} />
                    ) : (
                        <div className="absolute inset-0 flex items-center justify-center text-gray-300 text-sm">
                             Sinyal Yok
                        </div>
                    )}
                </div>
            </div>
        ))}
        <div className="h-12"></div>
      </div>
    </div>
  );
};

export default EdfViewer;