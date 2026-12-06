import MobileBottomNav from './MobileBottomNav';
import Sidebar from './Sidebar';

interface PageLayoutProps {
  children: React.ReactNode;
  activePath?: string;
}

export default function PageLayout({
  children,
  activePath = '/',
}: PageLayoutProps) {
  return (
    <div className='min-h-screen w-full bg-cinema-bg text-cinema-text'>
      <Sidebar activePath={activePath} />
      <main className='min-h-[calc(100vh-72px)] pb-24 md:pb-0'>{children}</main>
      <MobileBottomNav activePath={activePath} />
    </div>
  );
}
