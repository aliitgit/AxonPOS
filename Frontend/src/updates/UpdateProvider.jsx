import { createContext, useContext, useEffect, useState } from 'react';
import { version } from '../../package.json';

const ipc = window.axonUpdates;
const UpdateContext = createContext(null);
const initialState = { appVersion: version, status: ipc ? 'idle' : 'unsupported' };

export const updateStatusText = {
  idle: 'بانتظار فحص التحديثات',
  unsupported: 'التحديث التلقائي متاح في تطبيق Windows المثبّت',
  checking: 'جارٍ فحص التحديثات',
  available: 'تم العثور على تحديث',
  downloading: 'جارٍ تنزيل التحديث',
  ready: 'التحديث جاهز للتثبيت',
  current: 'أنت تستخدم أحدث إصدار',
  installing: 'جارٍ تجهيز التحديث وإعادة التشغيل',
  error: 'تعذّر إكمال التحديث',
};

export function UpdateProvider({ children }) {
  const [state, setState] = useState(initialState);

  useEffect(() => {
    if (!ipc) return;
    let active = true;
    let receivedEvent = false;
    const onState = (nextState) => {
      receivedEvent = true;
      setState(nextState);
    };
    const unsubscribe = ipc.subscribe(onState);
    ipc.snapshot().then((snapshot) => {
      if (active && !receivedEvent) setState(snapshot);
    }).catch((error) => {
      if (active && !receivedEvent) {
        setState({ ...initialState, status: 'error', error: error.message });
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const invoke = (action) => ipc?.[action]().catch((error) => {
    setState((current) => ({ ...current, status: 'error', error: error.message }));
  });

  return (
    <UpdateContext.Provider value={{
      state,
      check: () => invoke('check'),
      install: () => invoke('install'),
      readLog: () => ipc?.log(),
    }}>
      {children}
    </UpdateContext.Provider>
  );
}

export function useUpdates() {
  return useContext(UpdateContext);
}
