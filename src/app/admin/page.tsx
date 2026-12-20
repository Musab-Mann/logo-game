'use client';
import dynamic from 'next/dynamic';

// The screens use browser-only features (localStorage, fullscreen, camera-scanned URL), exactly like the original single-page app.
const Admin = dynamic(() => import('../../Admin'), { ssr: false, loading: () => <div className="stage-bg" style={{ height: '100%' }} /> });
export default function Page() { return <Admin />; }
