import { Outlet } from 'react-router-dom';
import Providers from '@/app/providers';
import ToastRegion from '@/shared/components/toast-region';

export default function App() {
  return (
    <Providers>
      <Outlet />
      <ToastRegion />
    </Providers>
  );
}
