import { BrowserRouter } from 'react-router-dom';
import 'react-toastify/dist/ReactToastify.css';

import { AppToastContainer } from './components/ui/AppToastContainer';
import { AuthProvider } from './context/auth-context';
import { LocaleProvider } from './context/locale-context';
import { ThemeProvider } from './context/theme-context';
import AppRoutes from './routes/AppRoutes';

function App() {
  return (
    <BrowserRouter>
      <LocaleProvider>
        <ThemeProvider>
          <AuthProvider>
            <AppToastContainer />
            <AppRoutes />
          </AuthProvider>
        </ThemeProvider>
      </LocaleProvider>
    </BrowserRouter>
  );
}

export default App;
