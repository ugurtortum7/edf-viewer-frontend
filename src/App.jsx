import { useState, useEffect, useCallback } from 'react'
import axios from 'axios';
import { useDropzone } from 'react-dropzone'; // YENİ: Dropzone kütüphanesi
import EdfViewer from './components/EdfViewer';

function App() {
  const [activeTab, setActiveTab] = useState('upload'); 
  const [selectedFileId, setSelectedFileId] = useState(null);
  const [files, setFiles] = useState([]);
  
  // YÜKLEME DURUMLARI
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  
  useEffect(() => {
    if (activeTab === 'files') {
      fetchFiles();
    }
  }, [activeTab]);

  const fetchFiles = async () => {
    try {
      const response = await fetch('http://127.0.0.1:8000/api/files', {
        headers: { 'Accept': 'application/json' }
      });
      const data = await response.json();
      setFiles(data);
    } catch (error) {
      console.error("Dosya listesi alınamadı:", error);
    }
  };

  const handleDelete = async (e, id) => {
    e.stopPropagation(); 
    if (!window.confirm("Bu dosyayı kalıcı olarak silmek istediğinize emin misiniz?")) return;

    try {
        await axios.delete(`http://127.0.0.1:8000/api/files/${id}`);
        setFiles(files.filter(file => file.id !== id));
    } catch (error) {
        console.error("Silme hatası:", error);
        alert("Dosya silinemedi.");
    }
  };

  // --- YENİ YÜKLEME FONKSİYONU (DROPZONE İÇİN) ---
  const onDrop = useCallback(async (acceptedFiles) => {
    const file = acceptedFiles[0];
    if (!file) return;

    if (!file.name.toLowerCase().endsWith('.edf')) {
      alert("Lütfen geçerli bir .edf dosyası seçin.");
      return;
    }

    setIsUploading(true);
    setUploadProgress(0);

    const formData = new FormData();
    formData.append('file', file);

    try {
      // 2GB+ dosyalar için timeout süresini uzatıyoruz (30 dakika)
      const response = await axios.post('http://127.0.0.1:8000/api/upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 1800000, // 30 dakika (Milisaniye cinsinden)
        onUploadProgress: (progressEvent) => {
            const percentCompleted = Math.round((progressEvent.loaded * 100) / progressEvent.total);
            setUploadProgress(percentCompleted);
        }
      });
      
      if (response.status === 200 || response.status === 201) {
        setTimeout(() => {
            alert("Dosya başarıyla yüklendi!");
            setActiveTab('files');
            setUploadProgress(0);
        }, 500);
      } 
    } catch (error) {
      console.error("Hata:", error);
      const message = error.response?.data?.message || "Yükleme başarısız. Dosya sunucu limitlerini aşıyor olabilir.";
      alert("HATA: " + message);
    } finally {
      setIsUploading(false);
    }
  }, []);

  // Dropzone Ayarları
  const { getRootProps, getInputProps, isDragActive } = useDropzone({ 
      onDrop, 
      accept: { 'application/octet-stream': ['.edf'] },
      multiple: false
  });

  const formatBytes = (bytes, decimals = 2) => {
    if (!+bytes) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(decimals))} ${sizes[i]}`;
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden text-slate-800 bg-[#F5F5F7] font-sans">
      
      {/* SIDEBAR */}
      <aside className="w-64 bg-white border-r border-gray-200 flex flex-col p-5 shrink-0 z-30">
        <div className="mb-10 pl-2">
          <h1 className="text-2xl font-bold tracking-tight text-gray-900">EDF Viewer</h1>
          <p className="text-xs text-gray-500 mt-1 font-medium">v1.5.0 (Final)</p>
        </div>
        
        <nav className="space-y-3">
          <button 
            onClick={() => { setActiveTab('files'); setSelectedFileId(null); }}
            className={`w-full text-left px-4 py-3 text-sm font-bold rounded-xl transition-all border ${
              activeTab === 'files' 
                ? 'bg-black text-white border-black shadow-lg shadow-gray-400/20' 
                : 'bg-white text-gray-600 border-gray-200 shadow-sm hover:border-gray-300 hover:text-black hover:shadow-md'
            }`}
          >
            Dosyalarım
          </button>
          <button 
            onClick={() => { setActiveTab('upload'); setSelectedFileId(null); }}
            className={`w-full text-left px-4 py-3 text-sm font-bold rounded-xl transition-all border ${
              activeTab === 'upload' 
                ? 'bg-black text-white border-black shadow-lg shadow-gray-400/20' 
                : 'bg-white text-gray-600 border-gray-200 shadow-sm hover:border-gray-300 hover:text-black hover:shadow-md'
            }`}
          >
            Yeni Yükle
          </button>
        </nav>
      </aside>

      {/* MAIN CONTENT */}
      <main className="flex-1 relative flex flex-col overflow-hidden">
        
        <div className="absolute top-0 left-0 w-full h-full overflow-hidden z-0 pointer-events-none">
             <div className="absolute top-[-10%] left-[-10%] w-[500px] h-[500px] bg-purple-200 rounded-full mix-blend-multiply filter blur-3xl opacity-30 animate-blob"></div>
             <div className="absolute top-[-10%] right-[-10%] w-[500px] h-[500px] bg-yellow-200 rounded-full mix-blend-multiply filter blur-3xl opacity-30 animate-blob animation-delay-2000"></div>
        </div>

        <div className="flex-1 z-10 w-full h-full p-6 overflow-hidden">
          
          {/* VIEWER EKRANI */}
          {activeTab === 'viewer' && selectedFileId && (
             <div className="w-full h-full bg-white rounded-3xl shadow-2xl border border-gray-100 overflow-hidden animate-in fade-in zoom-in duration-300">
                <EdfViewer 
                  fileId={selectedFileId} 
                  onBack={() => { setActiveTab('files'); setSelectedFileId(null); }} 
                />
             </div>
          )}

          {/* DOSYA LİSTESİ */}
          {activeTab === 'files' && !selectedFileId && (
             <div className="w-full max-w-5xl mx-auto mt-10">
                <div className="bg-white/80 backdrop-blur-xl rounded-3xl shadow-sm border border-white p-8">
                  <div className="flex justify-between items-center mb-6">
                    <h2 className="text-2xl font-bold text-gray-900">Kayıtlı Dosyalar</h2>
                    <button onClick={fetchFiles} className="text-sm font-medium text-blue-600 hover:bg-blue-50 px-3 py-1 rounded-lg transition-colors">Listeyi Yenile</button>
                  </div>

                  <div className="overflow-hidden rounded-xl border border-gray-100">
                    <table className="w-full text-left border-collapse">
                      <thead className="bg-gray-50 text-gray-500 text-xs uppercase tracking-wider">
                        <tr>
                          <th className="px-6 py-4 font-semibold">Dosya Adı</th>
                          <th className="px-6 py-4 font-semibold">Boyut</th>
                          <th className="px-6 py-4 font-semibold">Tarih</th>
                          <th className="px-6 py-4 text-right">İşlem</th>
                        </tr>
                      </thead>
                      <tbody className="bg-white divide-y divide-gray-100 text-sm">
                        {files.length === 0 ? (
                           <tr><td colSpan="4" className="px-6 py-10 text-center text-gray-400">Dosya bulunamadı.</td></tr>
                        ) : (
                          files.map((file) => (
                            <tr key={file.id} className="hover:bg-blue-50/50 transition-colors group cursor-pointer" onClick={() => { setSelectedFileId(file.id); setActiveTab('viewer'); }}>
                              <td className="px-6 py-4 font-medium text-gray-900">{file.original_name}</td>
                              <td className="px-6 py-4 text-gray-500">{formatBytes(file.size)}</td>
                              <td className="px-6 py-4 text-gray-500">{new Date(file.created_at).toLocaleDateString('tr-TR')}</td>
                              <td className="px-6 py-4 text-right flex justify-end gap-2">
                                <button className="text-white bg-black hover:bg-gray-800 px-4 py-2 rounded-lg text-xs font-medium transition-transform active:scale-95 shadow-md">
                                  Analiz Et
                                </button>
                                <button onClick={(e) => handleDelete(e, file.id)} className="text-red-600 bg-red-50 hover:bg-red-100 px-3 py-2 rounded-lg text-xs font-medium transition-colors border border-red-100">
                                  Sil
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
             </div>
          )}

          {/* UPLOAD EKRANI (REACT-DROPZONE ENTEGRASYONU) */}
          {activeTab === 'upload' && (
            <div className="h-full flex items-center justify-center">
              <div className="bg-white/80 backdrop-blur-xl p-12 rounded-[2rem] shadow-xl border border-white text-center max-w-lg w-full transition-all">
                
                {/* SÜRÜKLE BIRAK ALANI */}
                <div 
                    {...getRootProps()} 
                    className={`border-3 border-dashed rounded-3xl p-10 cursor-pointer transition-all duration-300 ${
                        isDragActive 
                            ? 'border-blue-500 bg-blue-50/50 scale-105' 
                            : 'border-gray-300 hover:border-blue-400 hover:bg-gray-50'
                    } ${isUploading ? 'pointer-events-none opacity-50' : ''}`}
                >
                    <input {...getInputProps()} />
                    
                    <div className="w-20 h-20 bg-gradient-to-tr from-blue-500 to-purple-500 text-white rounded-3xl shadow-lg flex items-center justify-center mx-auto mb-6">
                        {isUploading ? (
                            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-white"></div>
                        ) : (
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-10 h-10">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5m-13.5-9L12 3m0 0 4.5 4.5M12 3v13.5" />
                            </svg>
                        )}
                    </div>
                    
                    <h2 className="text-xl font-bold text-gray-900 mb-2">
                        {isDragActive ? 'Dosyayı Buraya Bırak' : 'Dosya Yükle'}
                    </h2>
                    <p className="text-gray-500 text-sm">
                        {isUploading 
                            ? 'Dosyanız güvenli bir şekilde sunucuya aktarılıyor...' 
                            : '.EDF dosyanızı sürükleyin veya seçmek için tıklayın'
                        }
                    </p>
                </div>

                {/* PROGRESS BAR */}
                {isUploading && (
                    <div className="mt-8 w-full">
                        <div className="flex justify-between text-xs font-semibold text-gray-500 mb-2">
                            <span>Yükleniyor...</span>
                            <span>%{uploadProgress}</span>
                        </div>
                        <div className="w-full bg-gray-100 rounded-full h-3 overflow-hidden border border-gray-200">
                            <div 
                                className="bg-black h-full rounded-full transition-all duration-300 ease-out" 
                                style={{ width: `${uploadProgress}%` }}
                            ></div>
                        </div>
                        <p className="text-xs text-gray-400 mt-3 animate-pulse">
                            Büyük dosyalar (2GB+) biraz zaman alabilir, lütfen bekleyin.
                        </p>
                    </div>
                )}
                
              </div>
            </div>
          )}

        </div>
      </main>
    </div>
  )
}

export default App