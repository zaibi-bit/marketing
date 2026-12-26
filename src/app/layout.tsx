import type { Metadata } from 'next';import './globals.css';
export const metadata:Metadata={title:'MailPilot — Email Marketing',description:'Simple, reliable email campaign management.'};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="en"><body>{children}</body></html>}
