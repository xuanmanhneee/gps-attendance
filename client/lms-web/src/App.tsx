import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from './app/auth-provider';
import { AppRouter } from './app/router';
import { SidebarProvider } from './context/sidebar-context';
import { ThemeProvider } from './context/theme-context';

export default function App() {
  return (
    <ThemeProvider>
      <SidebarProvider>
        <BrowserRouter>
          <AuthProvider>
            <AppRouter />
          </AuthProvider>
        </BrowserRouter>
      </SidebarProvider>
    </ThemeProvider>
  );
}
