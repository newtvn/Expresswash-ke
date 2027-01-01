import { useMemo, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { PageHeader, DataTable, StatusBadge, SearchInput } from '@/components/shared';
import type { Column } from '@/components/shared';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { UserPlus, ToggleLeft, ToggleRight, Edit, Trash2 } from '@/components/icons';
import { toast } from 'sonner';
import { Skeleton } from '@/components/ui/skeleton';
import { getUsers, updateUser, toggleUserActive, softDeleteUser } from '@/services/userService';
import { UserProfile } from '@/types';
import { UserRole } from '@/types/auth';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/lib/supabase';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

const formatJoinedDate = (value?: string) => {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' });
};

export const UserManagement = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [newUser, setNewUser] = useState({ name: '', email: '', phone: '', role: 'customer', zone: '', password: '' });
  const [creating, setCreating] = useState(false);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [editRole, setEditRole] = useState('');
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletingUser, setDeletingUser] = useState<UserProfile | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [page, setPage] = useState(1);
  const USERS_PER_PAGE = 20;

  const { data: allResult, isLoading } = useQuery({
    queryKey: ['admin', 'users', { search, page }],
    queryFn: () => getUsers({ page, limit: USERS_PER_PAGE, search: search || undefined }),
    keepPreviousData: true, // Smooth pagination UX
  });

  const toggleMutation = useMutation({
    mutationFn: (id: string) => toggleUserActive(id),
    onSuccess: (data) => {
      if (data.success) {
        toast.success(`User ${data.isActive ? 'activated' : 'deactivated'}`);
        qc.invalidateQueries({ queryKey: ['admin', 'users'] });
      }
    },
  });

  const handleEditRole = async () => {
    if (!editingUser || !editRole) return;
    try {
      const result = await updateUser(editingUser.id, { role: editRole });
      if (result.success) {
        toast.success('User role updated successfully');
        setEditDialogOpen(false);
        setEditingUser(null);
        qc.invalidateQueries({ queryKey: ['admin', 'users'] });
      } else {
        toast.error('Failed to update user role');
      }
    } catch (error) {
      toast.error('An error occurred while updating user role');
    }
  };

  const handleDeleteUser = async () => {
    if (!deletingUser || !user) return;
    setDeleting(true);
    try {
      const result = await softDeleteUser(deletingUser.id, user.id);
      if (result.success) {
        toast.success(`User ${deletingUser.name} deleted successfully`, {
          description: 'User data has been anonymized and marked as deleted',
        });
        setDeleteDialogOpen(false);
        setDeletingUser(null);
        qc.invalidateQueries({ queryKey: ['admin', 'users'] });
      } else {
        toast.error(result.message || 'Failed to delete user');
      }
    } catch (error) {
      toast.error('An error occurred while deleting user');
    } finally {
      setDeleting(false);
    }
  };

  const all = useMemo(() => allResult?.data ?? [], [allResult?.data]);
  const customers = useMemo(() => all.filter((userProfile) => userProfile.role === 'customer'), [all]);
  const drivers = useMemo(() => all.filter((userProfile) => userProfile.role === 'driver'), [all]);
  const staff = useMemo(
    () => all.filter((userProfile) => ['warehouse_staff', 'admin', 'super_admin'].includes(userProfile.role)),
    [all],
  );

  const handleCreateUser = async () => {
    if (!newUser.email || !newUser.password || !newUser.name) {
      toast.error('Name, email and password are required');
      return;
    }
    setCreating(true);
    try {
      const { error } = await supabase.auth.admin.createUser({
        email: newUser.email,
        password: newUser.password,
        user_metadata: {
          name: newUser.name,
          phone: newUser.phone,
          role: newUser.role,
          zone: newUser.zone,
        },
        email_confirm: true,
      });
      if (error) {
        toast.error(error.message);
      } else {
        toast.success(`User ${newUser.name} created successfully`);
        setAddDialogOpen(false);
        setNewUser({ name: '', email: '', phone: '', role: 'customer', zone: '', password: '' });
        qc.invalidateQueries({ queryKey: ['admin', 'users'] });
      }
    } finally {
      setCreating(false);
    }
  };

  const columns: Column<UserProfile>[] = useMemo(() => [
    { key: 'name', header: 'Name', sortable: true },
    { key: 'email', header: 'Email', sortable: true },
    { key: 'phone', header: 'Phone' },
    {
      key: 'role',
      header: 'Role',
      render: (row) => <StatusBadge status={row.role} />,
    },
    { key: 'zone', header: 'Zone' },
    {
      key: 'isActive',
      header: 'Status',
      render: (row) => (
        <Badge
          variant="outline"
          className={
            row.isActive
              ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
              : 'bg-gray-100 text-gray-600 border-gray-200'
          }
        >
          {row.isActive ? 'Active' : 'Inactive'}
        </Badge>
      ),
    },
    {
      key: 'createdAt',
      header: 'Joined',
      render: (row) => <span className="text-sm whitespace-nowrap">{formatJoinedDate(row.createdAt)}</span>,
    },
    {
      key: 'id',
      header: 'Actions',
      render: (row) => (
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={() => {
              setEditingUser(row);
              setEditRole(row.role);
              setEditDialogOpen(true);
            }}
            title="Edit Role"
            aria-label={`Edit ${row.name}'s role`}
          >
            <Edit className="w-4 h-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={() => toggleMutation.mutate(row.id)}
            title={row.isActive ? 'Deactivate' : 'Activate'}
            aria-label={`${row.isActive ? 'Deactivate' : 'Activate'} ${row.name}`}
          >
            {row.isActive ? <ToggleRight className="w-4 h-4 text-green-600" /> : <ToggleLeft className="w-4 h-4" />}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 ml-1 border-l border-border rounded-l-none text-red-600 hover:text-red-700 hover:bg-red-50"
            onClick={() => {
              setDeletingUser(row);
              setDeleteDialogOpen(true);
            }}
            title="Delete User"
            aria-label={`Delete ${row.name}`}
          >
            <Trash2 className="w-4 h-4" />
          </Button>
        </div>
      ),
    },
  ], [toggleMutation]);

  return (
    <div className="space-y-6">
      <PageHeader title="User Management" description="Manage customers, drivers, and staff">
        <Button onClick={() => setAddDialogOpen(true)}>
          <UserPlus className="w-4 h-4 mr-2" />
          Add User
        </Button>
      </PageHeader>

      <SearchInput
        onSearch={useCallback((v: string) => {
          setSearch(v);
          setPage(1); // Reset to page 1 on new search
        }, [])}
        placeholder="Search by name, email, or phone..."
        className="w-full sm:max-w-sm"
      />

      {isLoading ? (
        <div className="space-y-2">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
      ) : (
        <Tabs defaultValue="all" className="space-y-4">
          <TabsList>
            <TabsTrigger value="all">All ({allResult?.total ?? all.length})</TabsTrigger>
            <TabsTrigger value="customers">Customers</TabsTrigger>
            <TabsTrigger value="drivers">Drivers</TabsTrigger>
            <TabsTrigger value="staff">Staff</TabsTrigger>
          </TabsList>
          <TabsContent value="all"><DataTable data={all} columns={columns} searchable={false} pageSize={USERS_PER_PAGE} onRowClick={(row) => navigate(`/admin/users/${row.id}`)} /></TabsContent>
          <TabsContent value="customers"><DataTable data={customers} columns={columns} searchable={false} pageSize={USERS_PER_PAGE} onRowClick={(row) => navigate(`/admin/users/${row.id}`)} /></TabsContent>
          <TabsContent value="drivers"><DataTable data={drivers} columns={columns} searchable={false} pageSize={USERS_PER_PAGE} onRowClick={(row) => navigate(`/admin/users/${row.id}`)} /></TabsContent>
          <TabsContent value="staff">
            <DataTable
              data={staff}
              columns={columns}
              searchable={false}
              pageSize={USERS_PER_PAGE}
              onRowClick={(row) => navigate(`/admin/users/${row.id}`)}
            />
          </TabsContent>
        </Tabs>
      )}

      {/* Pagination Controls */}
      {!isLoading && allResult && (
        <div className="flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">
            Showing {((page - 1) * USERS_PER_PAGE) + 1} to {Math.min(page * USERS_PER_PAGE, allResult.total)} of {allResult.total} users
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage(p => Math.max(1, p - 1))}
              disabled={page === 1}
            >
              Previous
            </Button>
            <div className="flex items-center gap-2 px-3">
              <span className="text-sm">Page {page} of {Math.ceil(allResult.total / USERS_PER_PAGE)}</span>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage(p => p + 1)}
              disabled={page >= Math.ceil(allResult.total / USERS_PER_PAGE)}
            >
              Next
            </Button>
          </div>
        </div>
      )}

      {/* Edit Role Dialog */}
      <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit User Role</DialogTitle>
            <DialogDescription>
              Change the role for {editingUser?.name}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div>
              <Label>Current Role</Label>
              <p className="text-sm text-muted-foreground capitalize mt-1">
                {editingUser?.role?.replace('_', ' ')}
              </p>
            </div>
            <div>
              <Label>New Role</Label>
              <Select value={editRole} onValueChange={setEditRole}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="customer">Customer</SelectItem>
                  <SelectItem value="driver">Driver</SelectItem>
                  <SelectItem value="warehouse_staff">Warehouse Staff</SelectItem>
                  <SelectItem value="admin">Admin</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleEditRole}>Update Role</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete User Dialog */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete User</AlertDialogTitle>
            <AlertDialogDescription>
              Delete <strong>{deletingUser?.name}</strong>? They will lose access and their personal
              profile data will be anonymized. Historical business records will remain available.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteUser}
              disabled={deleting}
              className="bg-red-600 hover:bg-red-700"
            >
              {deleting ? 'Deleting...' : 'Delete User'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Add User Dialog */}
      <Dialog open={addDialogOpen} onOpenChange={setAddDialogOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Add New User</DialogTitle></DialogHeader>
          <div className="space-y-4 py-2">
            <div><Label>Full Name *</Label><Input value={newUser.name} onChange={(e) => setNewUser({ ...newUser, name: e.target.value })} placeholder="John Doe" /></div>
            <div><Label>Email *</Label><Input type="email" value={newUser.email} onChange={(e) => setNewUser({ ...newUser, email: e.target.value })} placeholder="john@example.com" /></div>
            <div><Label>Password *</Label><Input type="password" value={newUser.password} onChange={(e) => setNewUser({ ...newUser, password: e.target.value })} placeholder="Minimum 6 characters" /></div>
            <div><Label>Phone</Label><Input value={newUser.phone} onChange={(e) => setNewUser({ ...newUser, phone: e.target.value })} placeholder="+254 7XX XXX XXX" /></div>
            <div>
              <Label>Role</Label>
              <Select value={newUser.role} onValueChange={(v) => setNewUser({ ...newUser, role: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="customer">Customer</SelectItem>
                  <SelectItem value="driver">Driver</SelectItem>
                  <SelectItem value="warehouse_staff">Warehouse Staff</SelectItem>
                  <SelectItem value="admin">Admin</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Zone</Label>
              <Select value={newUser.zone} onValueChange={(v) => setNewUser({ ...newUser, zone: v })}>
                <SelectTrigger><SelectValue placeholder="Select zone" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Kitengela">Kitengela</SelectItem>
                  <SelectItem value="Athi River">Athi River</SelectItem>
                  <SelectItem value="Syokimau">Syokimau</SelectItem>
                  <SelectItem value="Mlolongo">Mlolongo</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddDialogOpen(false)}>Cancel</Button>
            <Button onClick={handleCreateUser} disabled={creating}>{creating ? 'Creating...' : 'Create User'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default UserManagement;
