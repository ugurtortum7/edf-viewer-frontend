// src/utils/Montages.js

export const BIPOLAR_MONTAGE_MAP = [
    // Sol Temporal
    { label: 'Fp1-F7',  plus: 'Fp1', minus: 'F7' },
    { label: 'F7-T3',   plus: 'F7',  minus: 'T3' },
    { label: 'T3-T5',   plus: 'T3',  minus: 'T5' },
    { label: 'T5-O1',   plus: 'T5',  minus: 'O1' },
    
    // Sağ Temporal
    { label: 'Fp2-F8',  plus: 'Fp2', minus: 'F8' },
    { label: 'F8-T4',   plus: 'F8',  minus: 'T4' },
    { label: 'T4-T6',   plus: 'T4',  minus: 'T6' },
    { label: 'T6-O2',   plus: 'T6',  minus: 'O2' },
    
    // Sol Parasagittal
    { label: 'Fp1-F3',  plus: 'Fp1', minus: 'F3' },
    { label: 'F3-C3',   plus: 'F3',  minus: 'C3' },
    { label: 'C3-P3',   plus: 'C3',  minus: 'P3' },
    { label: 'P3-O1',   plus: 'P3',  minus: 'O1' },
    
    // Sağ Parasagittal
    { label: 'Fp2-F4',  plus: 'Fp2', minus: 'F4' },
    { label: 'F4-C4',   plus: 'F4',  minus: 'C4' },
    { label: 'C4-P4',   plus: 'C4',  minus: 'P4' },
    { label: 'P4-O2',   plus: 'P4',  minus: 'O2' },
    
    // Orta Hat
    { label: 'Fz-Cz',   plus: 'Fz',  minus: 'Cz' },
    { label: 'Cz-Pz',   plus: 'Cz',  minus: 'Pz' }
];

export const applyMontage = (rawSignals, rawData, montageType) => {
    // 1. Güvenlik Kontrolü: Veri yoksa işlem yapma!
    if (!rawSignals || !rawData || rawSignals.length === 0 || rawData.length === 0) {
        return { signals: rawSignals || [], data: rawData || [] };
    }

    if (montageType === 'raw') {
        return { signals: rawSignals, data: rawData };
    }

    if (montageType === 'bipolar') {
        const newSignals = [];
        const newData = [];

        BIPOLAR_MONTAGE_MAP.forEach((rule, idx) => {
            // Kanal isimlerini bul (Büyük/küçük harf duyarsız)
            const plusIndex = rawSignals.findIndex(s => s.label.toLowerCase().includes(rule.plus.toLowerCase()));
            const minusIndex = rawSignals.findIndex(s => s.label.toLowerCase().includes(rule.minus.toLowerCase()));

            // İki kanal da bulunduysa VE verileri mevcutsa işlem yap
            if (plusIndex !== -1 && minusIndex !== -1 && rawData[plusIndex] && rawData[minusIndex]) {
                const plusSignal = rawSignals[plusIndex];
                
                newSignals.push({
                    ...plusSignal, 
                    label: rule.label, 
                    index: idx // Yeni sıra no
                });

                const pData = rawData[plusIndex];
                const mData = rawData[minusIndex];
                const len = Math.min(pData.length, mData.length);
                
                // Çıkarma İşlemi
                const diffData = new Array(len); // Performans için sabit boyutlu dizi
                for(let i=0; i < len; i++) {
                    diffData[i] = pData[i] - mData[i];
                }
                newData.push(diffData);
            }
        });

        // Eğer eşleşme yoksa boş dönmemek için ham veriyi ver
        if (newSignals.length === 0) return { signals: rawSignals, data: rawData };

        return { signals: newSignals, data: newData };
    }

    return { signals: rawSignals, data: rawData };
};