import { MemoryStick, Users, HardDrive, Cpu } from "lucide-react";

interface StatCardProps {
  icon: React.ReactNode;
  label: string;
  value: string;
  className?: string;
}

export function StatCard({ icon, label, value, className = "" }: StatCardProps) {
  return (
    <div className={`stat bg-base-200 ${className}`}>
      <div className="stat-figure text-primary">
        {icon}
      </div>
      <div className="stat-title">{label}</div>
      <div className="stat-value text-2xl">{value}</div>
    </div>
  );
}

interface RamWidgetProps {
  used: string;
  allocated: string;
  usedBytes: number;
  allocatedBytes: number;
}

export function RamWidget({ used, allocated, usedBytes, allocatedBytes }: RamWidgetProps) {
  const percentage = allocatedBytes > 0 ? (usedBytes / allocatedBytes) * 100 : 0;

  return (
    <div className="stat bg-base-200">
      <div className="stat-figure text-primary">
        <MemoryStick size={32} />
      </div>
      <div className="stat-title">RAM</div>
      <div className="stat-value text-2xl">{used} / {allocated}</div>
      <div className="stat-desc">
        <progress
          className="progress progress-primary w-full"
          value={percentage}
          max="100"
        ></progress>
      </div>
    </div>
  );
}

interface PlayerCountWidgetProps {
  current: number;
  max: number;
}

export function PlayerCountWidget({ current, max }: PlayerCountWidgetProps) {
  return (
    <div className="stat bg-base-200">
      <div className="stat-figure text-primary">
        <Users size={32} />
      </div>
      <div className="stat-title">Players</div>
      <div className="stat-value text-2xl">{current} / {max}</div>
    </div>
  );
}

interface DiskWidgetProps {
  used: string;
}

export function DiskWidget({ used }: DiskWidgetProps) {
  return (
    <div className="stat bg-base-200">
      <div className="stat-figure text-primary">
        <HardDrive size={32} />
      </div>
      <div className="stat-title">Disk</div>
      <div className="stat-value text-2xl">{used}</div>
    </div>
  );
}

interface CpuWidgetProps {
  percent: number;
}

export function CpuWidget({ percent }: CpuWidgetProps) {
  return (
    <div className="stat bg-base-200">
      <div className="stat-figure text-primary">
        <Cpu size={32} />
      </div>
      <div className="stat-title">CPU</div>
      <div className="stat-value text-2xl">{percent}%</div>
      <div className="stat-desc">
        <progress
          className="progress progress-primary w-full"
          value={percent}
          max="100"
        ></progress>
      </div>
    </div>
  );
}
