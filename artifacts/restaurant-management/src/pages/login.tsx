import { useState, type FormEvent } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { UtensilsCrossed, BarChart3, Clock, Users, ArrowRight, Eye, EyeOff, LayoutDashboard, Package, ShoppingCart, Truck, Heart, Shield, FileText } from "lucide-react";
import { motion } from "framer-motion";
import { useStaffAuth } from "@/context/auth-context";

export default function Login() {
  const [, setLocation] = useLocation();
  const { login } = useStaffAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setIsSubmitting(true);
    try {
      await login(username, password);
      setLocation("/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex h-[100dvh] w-full overflow-hidden bg-background">
      
      {/* Left Panel - Branding */}
      <motion.div 
        initial={{ x: "-100%" }}
        animate={{ x: 0 }}
        transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
        className="hidden lg:flex w-1/2 relative flex-col justify-between p-10 overflow-hidden bg-sidebar"
      >
        {/* Subtle dot grid overlay */}
        <div className="absolute inset-0 bg-[url('data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMjAiIGhlaWdodD0iMjAiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PGNpcmNsZSBjeD0iMiIgY3k9IjIiIHI9IjEiIGZpbGw9InJnYmEoMjU1LDI1NSwyNTUsMC4wNSkiLz48L3N2Zz4=')] [mask-image:linear-gradient(to_bottom,white,transparent)] pointer-events-none" />

        {/* Logo + Restaurant Name */}
        <div className="relative z-10 flex items-center gap-6 w-full">
          <div className="h-28 w-28 bg-white/90 border border-white/80 rounded-2xl shadow-2xl shrink-0 overflow-hidden flex items-center justify-center">
            <img
              src="/images/logo.png"
              alt="Logo"
              className="h-full w-full object-contain scale-[1.6]"
            />
          </div>
          <div className="flex flex-col min-w-0">
            <span className="text-3xl font-bold text-white leading-tight">Mohammed Noor Bukhari</span>
            <span className="text-3xl font-bold text-white leading-tight">Restaurant</span>
          </div>
        </div>

        {/* Decorative Feature Badges */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.4, duration: 0.7 }}
          className="relative z-10 grid grid-cols-3 gap-2"
        >
          {[
            { icon: <LayoutDashboard  className="w-4 h-4" />, label: "Dashboard",               color: "text-indigo-400  bg-indigo-500/10  border-indigo-500/20"  },
            { icon: <UtensilsCrossed  className="w-4 h-4" />, label: "Restaurant Operations",   color: "text-violet-400  bg-violet-500/10  border-violet-500/20"  },
            { icon: <Package          className="w-4 h-4" />, label: "Inventory & Warehouse",   color: "text-sky-400     bg-sky-500/10     border-sky-500/20"      },
            { icon: <ShoppingCart     className="w-4 h-4" />, label: "Procurement",             color: "text-emerald-400 bg-emerald-500/10 border-emerald-500/20" },
            { icon: <span className="text-[10px] font-bold leading-none">BHD</span>, label: "Accounts & Finance", color: "text-amber-400 bg-amber-500/10 border-amber-500/20" },
            { icon: <BarChart3        className="w-4 h-4" />, label: "Sales & Analytics",       color: "text-rose-400    bg-rose-500/10    border-rose-500/20"    },
            { icon: <Users            className="w-4 h-4" />, label: "Human Resources",         color: "text-purple-400  bg-purple-500/10  border-purple-500/20"  },
            { icon: <Truck            className="w-4 h-4" />, label: "Delivery Integrations",   color: "text-teal-400    bg-teal-500/10    border-teal-500/20"    },
            { icon: <Heart            className="w-4 h-4" />, label: "CRM & Loyalty",           color: "text-pink-400    bg-pink-500/10    border-pink-500/20"    },
            { icon: <Shield           className="w-4 h-4" />, label: "Administration",          color: "text-cyan-400    bg-cyan-500/10    border-cyan-500/20"    },
            { icon: <FileText         className="w-4 h-4" />, label: "Reports",                 color: "text-orange-400  bg-orange-500/10  border-orange-500/20"  },
          ].map((item, i) => (
            <motion.div
              key={item.label}
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.5 + i * 0.07, duration: 0.35 }}
              className={`flex items-center justify-start gap-2 px-3 py-2 rounded-xl border text-xs font-medium ${item.color}`}
            >
              {item.icon}
              {item.label}
            </motion.div>
          ))}
        </motion.div>

        {/* Text content */}
        <div className="relative z-10 max-w-xl">
          <h1 className="text-4xl font-bold tracking-tight text-white mb-3 leading-[1.1]">
            Powering 8 of Bahrain's finest restaurants
          </h1>
          <p className="text-base text-slate-400 mb-5 leading-relaxed font-light">
            The intelligent operating system for modern hospitality. Manage orders, tables, and performance in real-time.
          </p>

          <div className="space-y-4">
            <div className="flex items-center gap-4 text-slate-300">
              <div className="h-9 w-9 rounded-full bg-white/5 border border-white/10 flex items-center justify-center shrink-0">
                <BarChart3 className="h-4 w-4 text-indigo-400" />
              </div>
              <div>
                <h3 className="text-white font-medium text-sm">Real-time Analytics</h3>
                <p className="text-xs text-slate-500">Live revenue tracking across all your branches</p>
              </div>
            </div>
            <div className="flex items-center gap-4 text-slate-300">
              <div className="h-9 w-9 rounded-full bg-white/5 border border-white/10 flex items-center justify-center shrink-0">
                <Users className="h-4 w-4 text-violet-400" />
              </div>
              <div>
                <h3 className="text-white font-medium text-sm">Smart Table Management</h3>
                <p className="text-xs text-slate-500">Optimize floor plans and seating efficiency</p>
              </div>
            </div>
            <div className="flex items-center gap-4 text-slate-300">
              <div className="h-9 w-9 rounded-full bg-white/5 border border-white/10 flex items-center justify-center shrink-0">
                <Clock className="h-4 w-4 text-sky-400" />
              </div>
              <div>
                <h3 className="text-white font-medium text-sm">Lightning Fast POS</h3>
                <p className="text-xs text-slate-500">Accelerate ordering with our streamlined interface</p>
              </div>
            </div>
          </div>
        </div>

      </motion.div>

      {/* Right Panel - Login Form */}
      <motion.div 
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.3, duration: 0.6 }}
        className="w-full lg:w-1/2 flex items-center justify-center p-8 bg-card"
      >
        <div className="w-full max-w-sm">
          <div className="lg:hidden flex flex-col items-center gap-3 mb-10">
            <div className="h-28 w-28 bg-white rounded-2xl shadow-xl flex items-center justify-center overflow-hidden border border-gray-100">
              <img src="/images/logo.png" alt="Logo" className="h-full w-full object-contain scale-[1.5]" />
            </div>
            <span className="text-base font-bold text-foreground text-center leading-snug">Mohammed Noor Bukhari Restaurant</span>
          </div>

          <div className="mb-10 text-center lg:text-left">
            <h2 className="text-3xl font-bold tracking-tight text-foreground mb-2">Welcome back</h2>
            <p className="text-muted-foreground">Sign in to your account to continue</p>
          </div>

          <form className="space-y-5" onSubmit={handleSubmit}>
            <p className="rounded-xl border border-border bg-muted/30 px-4 py-3 text-sm leading-6 text-muted-foreground">
              Enter your assigned username and password to access your role, permissions, and branch.
            </p>
            <div className="space-y-2">
              <Label htmlFor="username">Username</Label>
              <Input
                id="username"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                placeholder="Enter your username"
                autoComplete="username"
                className="h-12 rounded-xl"
                disabled={isSubmitting}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  className="h-12 rounded-xl pr-11"
                  disabled={isSubmitting}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted-foreground hover:text-foreground"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            {error && <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
            <Button type="submit" disabled={isSubmitting} className="w-full h-12 text-base font-semibold shadow-lg shadow-red-700/30 rounded-xl group overflow-hidden relative">
                <div className="absolute inset-0 w-full h-full bg-gradient-to-r from-red-700 via-red-500 to-red-700 bg-[length:100%_auto] hover:bg-[length:200%_auto] transition-all duration-500 ease-out" />
                <span className="relative z-10 flex items-center justify-center gap-2 text-white">
                  {isSubmitting ? "Signing in..." : "Sign in securely"}
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                </span>
            </Button>
          </form>

          <div className="mt-10 text-center text-sm text-muted-foreground">
            Need access? Contact your system administrator for your username and password.
          </div>
        </div>
      </motion.div>
    </div>
  );
}
