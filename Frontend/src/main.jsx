import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { UpdateProvider } from './updates/UpdateProvider';
import UpdateProgress from './updates/UpdateProgress';
import { ThemeProvider } from './pages/constants/ThemeContext'; // 👈 تأكد من ضبط مسار استيراد ملف الـ Context لديك
import './index.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ThemeProvider>
      <UpdateProvider>
        <App />
        <UpdateProgress />
      </UpdateProvider>
    </ThemeProvider>
  </React.StrictMode>
);
