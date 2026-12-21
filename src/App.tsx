import { BrowserRouter } from "react-router-dom";
import { SessionProvider } from "@/context/SessionContext";
import { CustomerAuthProvider } from "@/context/CustomerAuthContext";
import { CartProvider } from "@/context/CartContext";
import { ToastProvider } from "@/context/ToastContext";
import { AppRoutes } from "@/routes/AppRoutes";

export function App() {
  return (
    <BrowserRouter>
      <SessionProvider>
        <CustomerAuthProvider>
          <CartProvider>
            <ToastProvider>
              <AppRoutes />
            </ToastProvider>
          </CartProvider>
        </CustomerAuthProvider>
      </SessionProvider>
    </BrowserRouter>
  );
}
