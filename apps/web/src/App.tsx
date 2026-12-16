import { Outlet } from 'react-router-dom';
import Providers from '@/app/providers';
import ToastRegion from '@/shared/components/toast-region';
import UpdatePrompt from '@/shared/components/update-prompt';

export default function App() {
  return (
    <Providers>
      <Outlet />
      <ToastRegion />
      <UpdatePrompt />
    </Providers>
  );
}
