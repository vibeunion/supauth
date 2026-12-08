import { capabilityUnavailable } from '../utils/api-contract.js';
import { pathSegment } from './storage-paths.js';
import { queryString } from './transport.js';
import type { SupaCloudAdapterTransport } from './adapter-transport.js';

export interface OrganizationJitSettings {
  enabled: boolean;
  domains: string[];
}

export function createDirectoryOperations(transport: SupaCloudAdapterTransport) {
  return {
    async listUsers(params: Record<string, unknown> = {}) {
      return transport.request(`/v1/projects/${transport.projectRef}/auth/users${queryString(params)}`);
    },

    async createUser(data: Record<string, unknown>) {
      return transport.request(`/v1/projects/${transport.projectRef}/auth/users`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
    },

    async getUser(userId: string) {
      return transport.request(`/v1/projects/${transport.projectRef}/auth/users/${userId}`);
    },

    async deleteUser(userId: string) {
      return transport.request(`/v1/projects/${transport.projectRef}/auth/users/${userId}`, {
        method: 'DELETE',
      });
    },

    async updateUser(userId: string, data: Record<string, unknown>) {
      return transport.request(`/v1/projects/${transport.projectRef}/auth/users/${userId}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      });
    },

    async suspendUser(userId: string, data: Record<string, unknown> = {}) {
      return transport.request(`/v1/projects/${transport.projectRef}/auth/users/${userId}/suspend`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
    },

    async unsuspendUser(userId: string) {
      return transport.request(`/v1/projects/${transport.projectRef}/auth/users/${userId}/unsuspend`, {
        method: 'POST',
      });
    },

    async revokeUserSession(_userId: string, _sessionId: string) {
      throw capabilityUnavailable('gotrue_admin_user_sessions');
    },

    async unlinkUserIdentity(_userId: string, _identityId: string) {
      throw capabilityUnavailable('gotrue_admin_identity_unlink');
    },

    async resetUserMfa(userId: string, factorId: string) {
      return transport.request(`/v1/projects/${transport.projectRef}/auth/users/${userId}/mfa/${factorId}/reset`, {
        method: 'POST',
      });
    },

    async generateUserActionLink(userId: string, data: Record<string, unknown>) {
      return transport.requestCapability(
        `/v1/projects/${transport.projectRef}/auth/users/${pathSegment(userId)}/action-link`,
        'gotrue_admin_generate_link',
        {
          method: 'POST',
          body: JSON.stringify(data),
        },
      );
    },

    async listUserSessions(_userId: string) {
      throw capabilityUnavailable('gotrue_admin_user_sessions');
    },

    async getUserRoleAssignments(userId: string, applicationId?: string) {
      return transport.request(
        `/v1/projects/${transport.projectRef}/auth/users/${pathSegment(userId)}/roles${queryString({ application_id: applicationId })}`,
      );
    },

    async resolveUserPermissions(userId: string, orgId?: string, applicationId?: string) {
      return transport.request(
        `/v1/projects/${transport.projectRef}/auth/users/${pathSegment(userId)}/permissions${queryString({
          org_id: orgId,
          application_id: applicationId,
        })}`,
      );
    },

    async listUserOrganizations(userId: string) {
      return transport.request(`/v1/projects/${transport.projectRef}/auth/users/${pathSegment(userId)}/organizations`);
    },

    async listUserOAuthGrants(userId: string, params: { include_revoked?: unknown } = {}) {
      return transport.request(
        `/v1/projects/${pathSegment(transport.projectRef)}/auth/users/${pathSegment(userId)}/grants${queryString({ include_revoked: params.include_revoked })}`,
      );
    },

    async revokeUserOAuthGrant(_userId: string, _clientId: string) {
      throw capabilityUnavailable('gotrue_admin_oauth_grants');
    },

    async listApplicationOAuthGrants(_applicationId: string) {
      throw capabilityUnavailable('gotrue_admin_oauth_grants');
    },

    async listOrganizations(params: Record<string, unknown> = {}) {
      return transport.request(`/v1/projects/${transport.projectRef}/organizations${queryString(params)}`);
    },

    async createOrganization(data: Record<string, unknown>) {
      return transport.request(`/v1/projects/${transport.projectRef}/organizations`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
    },

    async getOrganization(orgId: string) {
      return transport.request(`/v1/projects/${transport.projectRef}/organizations/${pathSegment(orgId)}`);
    },

    async updateOrganization(orgId: string, data: Record<string, unknown>) {
      return transport.request(`/v1/projects/${transport.projectRef}/organizations/${pathSegment(orgId)}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      });
    },

    async deleteOrganization(orgId: string) {
      return transport.request(`/v1/projects/${transport.projectRef}/organizations/${pathSegment(orgId)}`, {
        method: 'DELETE',
      });
    },

    async addOrganizationMember(orgId: string, data: Record<string, unknown>) {
      return transport.request(`/v1/projects/${transport.projectRef}/organizations/${pathSegment(orgId)}/members`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
    },

    async listOrganizationMembers(orgId: string, params: Record<string, unknown> = {}) {
      return transport.request(`/v1/projects/${transport.projectRef}/organizations/${pathSegment(orgId)}/members${queryString(params)}`);
    },

    async removeOrganizationMember(orgId: string, memberKey: string) {
      return transport.request(`/v1/projects/${transport.projectRef}/organizations/${pathSegment(orgId)}/members/${pathSegment(memberKey)}`, {
        method: 'DELETE',
      });
    },

    async updateOrganizationMember(orgId: string, memberKey: string, data: { role: string }) {
      return transport.requestCapability(`/v1/projects/${transport.projectRef}/organizations/${pathSegment(orgId)}/members/${pathSegment(memberKey)}`, 'business_organization_member_roles_v1', {
        method: 'PATCH',
        body: JSON.stringify(data),
      });
    },

    async getOrgRoleAssignments(orgId: string) {
      return transport.request(`/v1/projects/${transport.projectRef}/organizations/${pathSegment(orgId)}/roles`);
    },

    async listOrganizationInvitations(orgId: string) {
      return transport.request(`/v1/projects/${transport.projectRef}/organizations/${pathSegment(orgId)}/invitations`);
    },

    async createOrganizationInvitation(orgId: string, data: Record<string, unknown>) {
      return transport.request(`/v1/projects/${transport.projectRef}/organizations/${pathSegment(orgId)}/invitations`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
    },

    async acceptOrganizationInvitation(
      orgId: string,
      invitationId: string,
      data: { token: string },
      userAuthorization: string,
    ) {
      const invitationPath = `/v1/projects/${transport.projectRef}/organizations/${pathSegment(orgId)}/invitations/${pathSegment(invitationId)}`;
      return transport.requestAsGoTrueUser(`${invitationPath}/accept`, userAuthorization, {
        method: 'POST',
        body: JSON.stringify(data),
      });
    },

    async revokeOrganizationInvitation(orgId: string, invitationId: string) {
      const invitationPath = `/v1/projects/${transport.projectRef}/organizations/${pathSegment(orgId)}/invitations/${pathSegment(invitationId)}`;
      return transport.request(invitationPath, { method: 'DELETE' });
    },

    async getOrganizationJitSettings(orgId: string): Promise<unknown> {
      return transport.request(`/v1/projects/${transport.projectRef}/organizations/${pathSegment(orgId)}/jit`);
    },

    async updateOrganizationJitSettings(orgId: string, data: OrganizationJitSettings) {
      return transport.request(`/v1/projects/${transport.projectRef}/organizations/${pathSegment(orgId)}/jit`, {
        method: 'PUT',
        body: JSON.stringify(data),
      });
    },

    async reconcileOrganizationJitMemberships(userId: string) {
      return transport.request(`/v1/projects/${transport.projectRef}/organizations/jit/reconcile`, {
        method: 'POST',
        body: JSON.stringify({ user_id: userId }),
      });
    },

    async listOrganizationApplications(orgId: string) {
      return transport.request(`/v1/projects/${transport.projectRef}/organizations/${pathSegment(orgId)}/applications`);
    },

    async bindOrganizationApplication(orgId: string, appId: string) {
      return transport.request(`/v1/projects/${transport.projectRef}/organizations/${pathSegment(orgId)}/applications`, {
        method: 'POST',
        body: JSON.stringify({ application_id: appId }),
      });
    },

    async deleteOrganizationApplication(orgId: string, appId: string) {
      return transport.request(`/v1/projects/${transport.projectRef}/organizations/${pathSegment(orgId)}/applications/${pathSegment(appId)}`, {
        method: 'DELETE',
      });
    },

    async getOrganizationBranding(orgId: string) {
      return transport.requestCapability(
        `/v1/projects/${transport.projectRef}/organizations/${pathSegment(orgId)}/branding`,
        'business_organization_branding_v1',
      );
    },

    async updateOrganizationBranding(orgId: string, data: Record<string, unknown>) {
      return transport.requestCapability(`/v1/projects/${transport.projectRef}/organizations/${pathSegment(orgId)}/branding`, 'business_organization_branding_v1', {
        method: 'PUT',
        body: JSON.stringify(data),
      });
    },

    async listRoles() {
      return transport.request(`/v1/projects/${transport.projectRef}/rbac/roles`);
    },

    async createRole(data: Record<string, unknown>) {
      return transport.request(`/v1/projects/${transport.projectRef}/rbac/roles`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
    },

    async getRole(roleId: string) {
      return transport.request(`/v1/projects/${transport.projectRef}/rbac/roles/${pathSegment(roleId)}`);
    },

    async updateRole(roleId: string, data: Record<string, unknown>) {
      return transport.request(`/v1/projects/${transport.projectRef}/rbac/roles/${pathSegment(roleId)}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      });
    },

    async deleteRole(roleId: string) {
      return transport.request(`/v1/projects/${transport.projectRef}/rbac/roles/${pathSegment(roleId)}`, {
        method: 'DELETE',
      });
    },

    async listRolePermissions(roleId: string) {
      return transport.request(`/v1/projects/${transport.projectRef}/rbac/roles/${pathSegment(roleId)}/permissions`);
    },

    async createPermission(roleId: string, data: Record<string, unknown>) {
      return transport.request(`/v1/projects/${transport.projectRef}/rbac/roles/${pathSegment(roleId)}/permissions`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
    },

    async deletePermission(roleId: string, permissionId: string) {
      return transport.request(`/v1/projects/${transport.projectRef}/rbac/roles/${pathSegment(roleId)}/permissions/${pathSegment(permissionId)}`, {
        method: 'DELETE',
      });
    },

    async assignRole(roleId: string, data: Record<string, unknown>) {
      return transport.request(`/v1/projects/${transport.projectRef}/rbac/roles/${pathSegment(roleId)}/assign`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
    },

    async listRoleAssignments(roleId: string, params: Record<string, unknown> = {}) {
      return transport.request(`/v1/projects/${transport.projectRef}/rbac/roles/${pathSegment(roleId)}/assign${queryString(params)}`);
    },

    async revokeRole(roleId: string, assignmentId: string) {
      return transport.request(`/v1/projects/${transport.projectRef}/rbac/roles/${pathSegment(roleId)}/assign/${pathSegment(assignmentId)}`, {
        method: 'DELETE',
      });
    },

    async listApplicationRoleAssignments(applicationId: string) {
      return transport.request(`/v1/projects/${transport.projectRef}/rbac/applications/${pathSegment(applicationId)}/roles`);
    },
  };
}
