"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { Register, type RegisterState } from "./register";

const Ctx = createContext<Register | null>(null);

/** One register engine for the app, started once on the client. */
export function RegisterProvider({ children }: { children: ReactNode }) {
  const [register] = useState(() => new Register());
  useEffect(() => {
    void register.start();
    return () => register.stop();
  }, [register]);
  return <Ctx.Provider value={register}>{children}</Ctx.Provider>;
}

export function useRegister(): { register: Register; state: RegisterState } {
  const register = useContext(Ctx);
  if (!register) throw new Error("useRegister outside RegisterProvider");
  const state = useSyncExternalStore(register.subscribe, register.getState, register.getState);
  return { register, state };
}
