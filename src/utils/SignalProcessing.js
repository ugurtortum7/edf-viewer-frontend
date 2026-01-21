// src/utils/SignalProcessing.js

// IIR Filtre Algoritması (Biquad) - Dijital Sinyal İşleme Çekirdeği
class IIRFilter {
    constructor(b, a) {
      this.b = b;
      this.a = a;
      this.z = [0, 0]; // Gecikme hattı
    }
  
    process(input) {
      const output = [];
      for (let i = 0; i < input.length; i++) {
        const inVal = input[i];
        // Direct Form II Transposed yapısı
        const outVal = this.b[0] * inVal + this.z[0];
        this.z[0] = this.b[1] * inVal - this.a[1] * outVal + this.z[1];
        this.z[1] = this.b[2] * inVal - this.a[2] * outVal;
        output.push(outVal);
      }
      return output;
    }
}
  
// 50Hz Şebeke Gürültüsünü (Mains Hum) Temizleyen Filtre
export const applyNotchFilter = (data, sampleRate, freq = 50) => {
    if (!data || data.length === 0) return data;

    const nyquist = sampleRate / 2;
    const normFreq = freq / nyquist;
    const bandwidth = 0.12; // Filtre genişliği

    // Biquad Notch Katsayı Hesabı
    const arg = 2 * Math.PI * normFreq;
    const sn = Math.sin(arg);
    const cs = Math.cos(arg);
    const alpha = sn * Math.sinh(Math.log(2) / 2 * bandwidth * arg / sn);

    const b0 = 1;
    const b1 = -2 * cs;
    const b2 = 1;
    const a0 = 1 + alpha;
    const a1 = -2 * cs;
    const a2 = 1 - alpha;

    // Normalize et
    const b = [b0 / a0, b1 / a0, b2 / a0];
    const a = [1, a1 / a0, a2 / a0];

    const filter = new IIRFilter(b, a);
    
    // Tek yönlü filtreleme (Gerçek zamanlı simülasyon)
    return filter.process(data);
};

// Kas Hareketlerini Yumuşatan Filtre (Low Pass Benzeri)
export const applyBandpassFilter = (data) => {
    if (!data || data.length < 5) return data;
    
    const output = [];
    // 5 noktalı hareketli ortalama (Basit ama etkilidir)
    for(let i=2; i<data.length-2; i++) {
        const avg = (data[i-2] + data[i-1] + data[i] + data[i+1] + data[i+2]) / 5;
        output.push(avg);
    }
    // Veri boyutu bozulmasın diye baş ve sonu doldur
    return [data[0], data[1], ...output, data[data.length-2], data[data.length-1]];
};